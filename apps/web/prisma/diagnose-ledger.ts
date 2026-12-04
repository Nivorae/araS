import { Prisma, PrismaClient } from "@prisma/client";
import { diagnoseLedger, formatReport } from "./ledger-diagnostics";

// Read-only check for ledger damage left by bugs fixed in December 2026 —
// see ledger-diagnostics.ts for what it looks for. Prints a report and changes
// nothing: every query runs in one READ ONLY transaction, so even a mistake in
// this file can't write. Safe to point at production.
//
//   pnpm --filter @repo/web db:diagnose                 # whatever .env points at
//   pnpm --filter @repo/web db:diagnose -- --json       # machine-readable
//   pnpm --filter @repo/web db:diagnose -- --user user_x
//
// To read production, set DATABASE_URL for this one command; dotenv doesn't
// override a variable that is already set:
//   PowerShell: $env:DATABASE_URL="<production url>"; pnpm --filter @repo/web db:diagnose
//   bash:       DATABASE_URL="<production url>" pnpm --filter @repo/web db:diagnose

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

async function main() {
  const json = process.argv.includes("--json");
  const userId = argValue("--user");
  const prisma = new PrismaClient();

  try {
    if (!json) console.error(`讀取：${describeTarget(process.env.DATABASE_URL)}（唯讀）`);

    const data = await prisma.$transaction(
      async (tx) => {
        // Postgres refuses any write until the transaction ends. The isolation
        // level goes through Prisma's option below instead: on the Supabase
        // pooler a statement has already run by the time this callback starts,
        // and SET TRANSACTION ISOLATION LEVEL is only accepted before any query.
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const [mode] = await tx.$queryRawUnsafe<{ transaction_read_only: string }[]>(
          "SHOW transaction_read_only"
        );
        if (mode?.transaction_read_only !== "on") {
          throw new Error("無法把交易設成唯讀，已中止，沒有讀取任何資料。");
        }

        const where = userId ? { userId } : {};
        const entries = await tx.entry.findMany({
          where,
          select: {
            id: true,
            userId: true,
            name: true,
            topCategory: true,
            value: true,
            createdAt: true,
          },
        });
        const entryIds = entries.map((e) => e.id);
        const [rows, loans] = await Promise.all([
          tx.entryHistory.findMany({
            where: { entryId: { in: entryIds } },
            select: {
              id: true,
              entryId: true,
              delta: true,
              balance: true,
              note: true,
              createdAt: true,
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          }),
          tx.loan.findMany({
            where: { entryId: { in: entryIds } },
            select: { entryId: true, totalAmount: true },
          }),
        ]);
        return { entries, rows, loans };
      },
      {
        // One snapshot for every read.
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 15_000,
        timeout: 120_000,
      }
    );

    const findings = diagnoseLedger(data.entries, data.rows, data.loans);
    if (json) {
      console.log(JSON.stringify(findings, null, 2));
    } else {
      console.error(
        `已檢查 ${new Set(data.entries.map((e) => e.userId)).size} 位使用者、` +
          `${data.entries.length} 個項目、${data.rows.length} 筆紀錄。\n`
      );
      console.log(formatReport(findings));
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
