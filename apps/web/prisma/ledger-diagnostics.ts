import { Prisma } from "@prisma/client";
import { LIABILITY_TOP_CATEGORIES } from "@repo/shared";
import { runningBalances } from "../services/history-ledger";

// Pure analysis behind diagnose-ledger.ts: finds the marks three fixed ledger
// bugs left in existing data. The fixes stop new damage; rows already written
// stay wrong until someone corrects them, so this lists them for a human to
// review. No database access here — the CLI loads the rows. Bug 3 alone has a
// mechanical fix, planned by planDriftRepairs() for repair-ledger-drift.ts.
//
// The bugs, as the old code wrote them:
// 1. Transfers ignored liabilities: the source always went down and the target
//    always went up. Repaying a card (bank → card) raised the debt, and a cash
//    advance (card → wallet) lowered it.
// 2. Editing a loan sent back the form's pre-filled original principal as the
//    new balance, posting a "手動調整餘額" row that reset what had been repaid.
// 3. Running balances were written from the balance at the moment of writing,
//    so a back-dated or same-day record left later rows' `balance` stale.

type Amount = Prisma.Decimal | number | string;

export interface DiagnosticEntry {
  id: string;
  userId: string;
  name: string;
  topCategory: string;
  value: Amount;
  createdAt: Date;
}

export interface DiagnosticRow {
  id: string;
  entryId: string;
  delta: Amount;
  balance: Amount;
  note: string | null;
  createdAt: Date;
}

export interface DiagnosticLoan {
  entryId: string;
  totalAmount: Amount;
}

export type FindingKind =
  | "LIABILITY_TRANSFER_REVERSED"
  | "LOAN_BALANCE_RESET"
  | "BALANCE_DRIFT"
  | "OPENING_GAP";

export interface Finding {
  kind: FindingKind;
  userId: string;
  entryId: string;
  entryName: string;
  historyId?: string;
  date?: Date;
  note?: string | null;
  // What the finding is about, as a number (a row's delta, a drift, a gap).
  amount: number;
  // A correcting delta to post on the entry, when one follows from the data.
  // Absent when only the user can say what the right figure is.
  suggestedDelta?: number;
  detail: string;
}

// EntryHistory arrived in migration 20260413060324_add_entry_history. An entry
// older than that legitimately starts with a balance no row explains.
export const HISTORY_INTRODUCED_AT = new Date("2026-04-13T06:03:24Z");

const LIABILITIES = new Set(LIABILITY_TOP_CATEGORIES);
const dec = (v: Amount) => new Prisma.Decimal(v);

// Amounts used to arrive as JS floats, so stored sums carry residue around
// 1e-11 (0.1 + 0.2). Differences below a cent are that residue, not money.
export const TOLERANCE = dec("0.01");
export const differs = (a: Amount, b: Amount) =>
  dec(a).minus(b).abs().greaterThanOrEqualTo(TOLERANCE);

// The notes transfer() writes when the user leaves the note empty — the only
// transfer rows that can be recognised afterwards.
const INCOMING_NOTE = /^轉帳自「.*」$/;
const OUTGOING_NOTE = /^轉帳至「.*」(（含手續費 \$[\d.]+）)?$/;
const LOAN_ADJUST_NOTE = "手動調整餘額";

function canonical(rows: DiagnosticRow[]): DiagnosticRow[] {
  return [...rows].sort((a, b) => {
    const t = a.createdAt.getTime() - b.createdAt.getTime();
    if (t !== 0) return t;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

function groupByEntry(rows: DiagnosticRow[]): Map<string, DiagnosticRow[]> {
  const rowsByEntry = new Map<string, DiagnosticRow[]>();
  for (const row of rows) {
    const list = rowsByEntry.get(row.entryId);
    if (list) list.push(row);
    else rowsByEntry.set(row.entryId, [row]);
  }
  return rowsByEntry;
}

export interface DriftRepair {
  userId: string;
  entryId: string;
  // Largest stale balance, for the report.
  worst: Prisma.Decimal;
  updates: { historyId: string; from: Prisma.Decimal; to: Prisma.Decimal }[];
}

export interface DriftSkip {
  userId: string;
  entryId: string;
  gap: Prisma.Decimal;
}

// Plan for repair-ledger-drift.ts: the running balances rebalance() would
// write on each drifted entry's next save, computed now. Entries whose total
// doesn't match their records are skipped — anchoring on the total would put
// the unrecorded amount at the very start of the history, a guess about when
// it happened that only the user can make.
export function planDriftRepairs(
  entries: DiagnosticEntry[],
  rows: DiagnosticRow[]
): { repairs: DriftRepair[]; skipped: DriftSkip[] } {
  const rowsByEntry = groupByEntry(rows);
  const repairs: DriftRepair[] = [];
  const skipped: DriftSkip[] = [];
  for (const entry of entries) {
    const ordered = canonical(rowsByEntry.get(entry.id) ?? []);
    if (ordered.length === 0) continue;
    const expected = runningBalances(
      ordered.map((r) => r.delta),
      entry.value
    );
    if (!ordered.some((row, i) => differs(row.balance, expected[i]!))) continue;

    const base = { userId: entry.userId, entryId: entry.id };
    const gap = ordered.reduce((sum, r) => sum.minus(r.delta), dec(entry.value));
    if (differs(gap, 0)) {
      skipped.push({ ...base, gap });
      continue;
    }
    // Every row that isn't exact, as rebalance() would — float residue included.
    const updates = ordered
      .map((row, i) => ({ historyId: row.id, from: dec(row.balance), to: expected[i]! }))
      .filter((u) => !u.from.equals(u.to));
    const worst = updates.reduce((max, u) => {
      const diff = u.from.minus(u.to).abs();
      return diff.greaterThan(max) ? diff : max;
    }, dec(0));
    repairs.push({ ...base, worst, updates });
  }
  return { repairs, skipped };
}

export function diagnoseLedger(
  entries: DiagnosticEntry[],
  rows: DiagnosticRow[],
  loans: DiagnosticLoan[]
): Finding[] {
  const rowsByEntry = groupByEntry(rows);
  const principalByEntry = new Map(loans.map((l) => [l.entryId, dec(l.totalAmount)]));

  const findings: Finding[] = [];
  for (const entry of entries) {
    const ordered = canonical(rowsByEntry.get(entry.id) ?? []);
    if (ordered.length === 0) continue;
    const base = { userId: entry.userId, entryId: entry.id, entryName: entry.name };
    const expected = runningBalances(
      ordered.map((r) => r.delta),
      entry.value
    );

    if (LIABILITIES.has(entry.topCategory)) {
      for (const row of ordered) {
        const delta = dec(row.delta);
        const note = row.note ?? "";
        // Money arriving at a debt is a repayment and must lower it; money
        // leaving it is a cash advance and must raise it.
        const reversed =
          (INCOMING_NOTE.test(note) && delta.greaterThan(0)) ||
          (OUTGOING_NOTE.test(note) && delta.lessThan(0));
        if (!reversed) continue;
        findings.push({
          ...base,
          kind: "LIABILITY_TRANSFER_REVERSED",
          historyId: row.id,
          date: row.createdAt,
          note: row.note,
          amount: delta.toNumber(),
          // The row moved the debt by `delta` where it should have moved it by
          // −delta, so the balance is off by twice the row.
          suggestedDelta: delta.times(-2).toNumber(),
          detail: INCOMING_NOTE.test(note) ? "還款被記成負債增加" : "預借現金被記成負債減少",
        });
      }
    }

    const principal = principalByEntry.get(entry.id);
    if (principal) {
      ordered.forEach((row, i) => {
        const delta = dec(row.delta);
        if (row.note !== LOAN_ADJUST_NOTE || !delta.greaterThan(0)) return;
        if (differs(expected[i]!, principal)) return;
        findings.push({
          ...base,
          kind: "LOAN_BALANCE_RESET",
          historyId: row.id,
          date: row.createdAt,
          note: row.note,
          amount: delta.toNumber(),
          // Usually −delta (undo the reset), unless the user really meant to
          // set the balance back to the original principal.
          suggestedDelta: delta.negated().toNumber(),
          detail: `餘額被調回原始本金 ${principal.toNumber()}，疑似編輯貸款時的舊 bug`,
        });
      });
    }

    const drifted = ordered.filter((row, i) => differs(row.balance, expected[i]!));
    if (drifted.length > 0) {
      const worst = drifted.reduce((max, row) => {
        const i = ordered.indexOf(row);
        const diff = dec(row.balance).minus(expected[i]!).abs();
        return diff.greaterThan(max) ? diff : max;
      }, dec(0));
      findings.push({
        ...base,
        kind: "BALANCE_DRIFT",
        amount: worst.toNumber(),
        detail: `${drifted.length} 筆紀錄的累計餘額與依序重算的結果不同（最大差 ${worst.toNumber()}）。影響明細上的累計餘額和淨值圖的過去數值，項目目前的總額不受影響；下一次寫入這個項目時會自動重算`,
      });
    }

    const explained = ordered.reduce((sum, r) => sum.plus(r.delta), dec(0));
    const gap = dec(entry.value).minus(explained);
    if (differs(gap, 0)) {
      const legacy = entry.createdAt < HISTORY_INTRODUCED_AT;
      findings.push({
        ...base,
        kind: "OPENING_GAP",
        amount: gap.toNumber(),
        detail: legacy
          ? `目前總額比所有紀錄加總多 ${gap.toNumber()}；項目早於明細功能建立，這通常是正常的期初餘額`
          : `目前總額比所有紀錄加總多 ${gap.toNumber()}，但項目建立時已有明細功能 —— 有一筆異動沒有留下紀錄`,
      });
    }
  }
  return findings;
}

const LABELS: Record<FindingKind, string> = {
  LIABILITY_TRANSFER_REVERSED: "負債轉帳方向相反",
  LOAN_BALANCE_RESET: "貸款餘額被調回原始本金",
  BALANCE_DRIFT: "明細累計餘額不一致",
  OPENING_GAP: "總額與紀錄加總不符",
};

// Plain-text report, grouped by user and entry, most serious kinds first.
export function formatReport(findings: Finding[]): string {
  if (findings.length === 0) return "沒有發現任何問題。";
  const order: FindingKind[] = [
    "LIABILITY_TRANSFER_REVERSED",
    "LOAN_BALANCE_RESET",
    "OPENING_GAP",
    "BALANCE_DRIFT",
  ];
  const lines: string[] = [];
  const counts = order
    .map((k) => [k, findings.filter((f) => f.kind === k).length] as const)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${LABELS[k]} ${n}`);
  lines.push(`共 ${findings.length} 項：${counts.join("、")}`, "");

  const byUser = new Map<string, Finding[]>();
  for (const f of findings) byUser.set(f.userId, [...(byUser.get(f.userId) ?? []), f]);
  for (const [userId, list] of byUser) {
    lines.push(`使用者 ${userId}`);
    const sorted = [...list].sort(
      (a, b) => a.entryId.localeCompare(b.entryId) || order.indexOf(a.kind) - order.indexOf(b.kind)
    );
    for (const f of sorted) {
      const when = f.date ? ` ${f.date.toISOString().slice(0, 10)}` : "";
      const row = f.historyId ? ` 紀錄 ${f.historyId}${when}` : "";
      const fix = f.suggestedDelta !== undefined ? `；建議補一筆 ${f.suggestedDelta}` : "";
      lines.push(`  [${LABELS[f.kind]}] ${f.entryName}（${f.entryId}）${row}`);
      lines.push(`    ${f.detail}${fix}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
