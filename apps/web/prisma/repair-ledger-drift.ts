import { existsSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { lockEntries } from "../services/history-ledger";
import { planDriftRepairs } from "./ledger-diagnostics";

// Rewrites the stale running balances that db:diagnose reports as
// 明細累計餘額不一致 (bug 3 in ledger-diagnostics.ts) — the same rewrite the
// app does on an entry's next save, done now. Only EntryHistory.balance
// changes: no entry total, no delta, no row added or removed. Entries whose
// total doesn't match their records are skipped and listed (see
// planDriftRepairs).
//
//   pnpm --filter @repo/web db:repair-drift                                   # dry run
//   pnpm --filter @repo/web db:repair-drift -- --apply --backup <file.json>
//
// Targets DATABASE_URL, overridable for one command like db:diagnose. --apply
// needs --backup: a new file, outside the repo, that receives every balance of
// every entry about to change before anything is written. Each entry is fixed
// in its own transaction, under the same row lock the app takes, and re-planned
// from what that transaction reads — an entry someone saved in the meantime
// has already been rebalanced and is left alone.

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

// Host and database name only — never the credentials.
function describeTarget(url: string | undefined): string {
  if (!url) return "（未設定 DATABASE_URL）";
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return "（無法解析的 DATABASE_URL）";
  }
}

const ENTRY_SELECT = {
  id: true,
  userId: true,
  name: true,
  topCategory: true,
  value: true,
  createdAt: true,
} as const;
const ROW_SELECT = {
  id: true,
  entryId: true,
  delta: true,
  balance: true,
  note: true,
  createdAt: true,
} as const;

async function main() {
  const apply = process.argv.includes("--apply");
  const backupPath = argValue("--backup");
  if (apply && !backupPath) throw new Error("--apply 需要 --backup <新檔案路徑>。");
  if (backupPath && existsSync(backupPath)) throw new Error(`備份檔已存在，不覆寫：${backupPath}`);

  const target = describeTarget(process.env.DATABASE_URL);
  const prisma = new PrismaClient();
  try {
    console.log(`${apply ? "寫入" : "試算（不寫入）"}：${target}`);

    const entries = await prisma.entry.findMany({ select: ENTRY_SELECT });
    const rows = await prisma.entryHistory.findMany({ select: ROW_SELECT });
    const { repairs, skipped } = planDriftRepairs(entries, rows);

    const rowCount = repairs.reduce((n, r) => n + r.updates.length, 0);
    console.log(`要重算：${repairs.length} 個項目、${rowCount} 筆紀錄的累計餘額`);
    for (const r of repairs) {
      console.log(`  ${r.entryId}  ${r.updates.length} 筆，最大差 ${r.worst.toNumber()}`);
    }
    if (skipped.length > 0) {
      console.log(`略過（總額與紀錄加總不符，要人工判斷）：${skipped.length} 個項目`);
      for (const s of skipped) console.log(`  ${s.entryId}  差 ${s.gap.toNumber()}`);
    }
    if (!apply || repairs.length === 0) {
      if (!apply)
        console.log("\n試算結束，沒有寫入任何資料。加上 --apply --backup <檔案> 才會寫入。");
      return;
    }

    // Every row of every entry about to change, so the run can be undone.
    const targets = new Set(repairs.map((r) => r.entryId));
    const backup = {
      target,
      takenAt: new Date().toISOString(),
      rows: rows
        .filter((row) => targets.has(row.entryId))
        .map((row) => ({ id: row.id, entryId: row.entryId, balance: row.balance.toString() })),
    };
    writeFileSync(backupPath!, JSON.stringify(backup, null, 2), { flag: "wx" });
    const backedUp = new Set(backup.rows.map((r) => r.id));
    console.log(`\n已備份 ${backup.rows.length} 筆的原始累計餘額：${backupPath}`);

    let fixedEntries = 0;
    let fixedRows = 0;
    for (const planned of repairs) {
      const written = await prisma.$transaction(
        async (tx) => {
          await lockEntries(tx, planned.userId, [planned.entryId]);
          const entry = await tx.entry.findFirst({
            where: { id: planned.entryId, userId: planned.userId },
            select: ENTRY_SELECT,
          });
          if (!entry) return "項目已刪除";
          const fresh = await tx.entryHistory.findMany({
            where: { entryId: entry.id },
            select: ROW_SELECT,
          });
          const [repair] = planDriftRepairs([entry], fresh).repairs;
          if (!repair) return "已不需要重算";
          if (repair.updates.some((u) => !backedUp.has(u.historyId))) {
            return "有備份後才新增的紀錄，略過";
          }
          for (const u of repair.updates) {
            await tx.entryHistory.update({ where: { id: u.historyId }, data: { balance: u.to } });
          }
          return repair.updates.length;
        },
        { maxWait: 15_000, timeout: 60_000 }
      );
      if (typeof written === "number") {
        fixedEntries += 1;
        fixedRows += written;
      } else {
        console.log(`  ${planned.entryId}：${written}`);
      }
    }
    console.log(`完成：重算 ${fixedEntries} 個項目、${fixedRows} 筆紀錄。`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
