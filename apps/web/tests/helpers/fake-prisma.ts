import { Prisma } from "@prisma/client";

// In-memory stand-in for the subset of PrismaClient the ledger-backed services
// use (entries, dividends, loans). Tests assert on resulting balances instead
// of on the exact sequence of Prisma calls, so a correct refactor doesn't
// break them and a wrong one can't hide behind matching call shapes.
//
// Faithful where the services depend on it:
// - Decimal columns come back as Prisma.Decimal (services call .toNumber()).
// - ids sort in creation order, like Prisma's cuid() — the ledger relies on
//   that as its same-timestamp tiebreaker.
// - createdAt defaults to a clock that advances one second per insert.
// Not modelled: real concurrency, constraint errors, cascades.

type Row = Record<string, unknown>;
type Args = {
  where?: Row;
  data?: Row;
  select?: Record<string, unknown>;
  include?: Record<string, unknown>;
  orderBy?: Row | Row[];
  take?: number;
  by?: string[];
  _sum?: Record<string, unknown>;
  _count?: Record<string, unknown>;
};

const DECIMALS: Record<string, string[]> = {
  entry: ["value"],
  entryHistory: ["delta", "balance", "units", "pricePerShare"],
  loan: ["totalAmount", "annualInterestRate"],
  dividend: ["amount", "perShare", "shares", "reinvestAmount", "reinvestPrice", "reinvestUnits"],
  transaction: ["amount"],
  insurance: [],
};

const DEFAULTS: Record<string, Row> = {
  entry: { stockCode: null, bankCode: null, note: null, includeInChart: true },
  entryHistory: { units: null, pricePerShare: null, note: null },
  loan: { gracePeriodMonths: 0, overrideTermMonths: null },
  dividend: {
    perShare: null,
    shares: null,
    note: null,
    bankEntryId: null,
    bankHistoryId: null,
    transactionId: null,
    reinvestedAt: null,
    reinvestAmount: null,
    reinvestPrice: null,
    reinvestUnits: null,
    reinvestHistoryId: null,
    reinvestBankHistoryId: null,
  },
  transaction: { note: null },
};

const comparable = (v: unknown) =>
  v instanceof Date ? v.getTime() : v instanceof Prisma.Decimal ? v.toNumber() : v;

export function createFakePrisma(start = new Date("2026-12-01T03:00:00Z")) {
  let seq = 0;
  let clock = start.getTime();
  const tables: Record<string, Row[]> = {
    entry: [],
    entryHistory: [],
    loan: [],
    dividend: [],
    transaction: [],
    insurance: [],
  };
  // Every `SELECT … FOR UPDATE` / advisory-lock statement, with its values.
  const lockCalls: unknown[][] = [];

  const nextId = () => `c${String(++seq).padStart(12, "0")}`;
  const tick = () => new Date((clock += 1000));

  function normalize(model: string, data: Row): Row {
    const out: Row = { ...data };
    for (const f of DECIMALS[model] ?? []) {
      const v = out[f];
      if (v !== undefined && v !== null) out[f] = new Prisma.Decimal(v as Prisma.Decimal.Value);
    }
    return out;
  }

  function matches(model: string, row: Row, where?: Row): boolean {
    if (!where) return true;
    return Object.entries(where).every(([key, cond]) => {
      if (cond === undefined) return true;
      if (key === "entry" && (model === "entryHistory" || model === "loan")) {
        const parent = tables.entry!.find((e) => e.id === row.entryId);
        return !!parent && matches("entry", parent, cond as Row);
      }
      const value = row[key];
      if (
        cond !== null &&
        typeof cond === "object" &&
        !(cond instanceof Date) &&
        !(cond instanceof Prisma.Decimal)
      ) {
        const c = cond as Row;
        if ("in" in c) return (c.in as unknown[]).includes(value);
        if ("gt" in c) return (comparable(value) as number) > (comparable(c.gt) as number);
        if ("gte" in c) return (comparable(value) as number) >= (comparable(c.gte) as number);
        if ("lt" in c) return (comparable(value) as number) < (comparable(c.lt) as number);
        throw new Error(`fake prisma: unsupported filter on ${model}.${key}`);
      }
      return comparable(value) === comparable(cond);
    });
  }

  function sort(rows: Row[], orderBy?: Row | Row[]): Row[] {
    if (!orderBy) return rows;
    const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).flatMap((o) => Object.entries(o));
    return [...rows].sort((a, b) => {
      for (const [k, dir] of keys) {
        const av = comparable(a[k]) as number | string;
        const bv = comparable(b[k]) as number | string;
        if (av < bv) return dir === "asc" ? -1 : 1;
        if (av > bv) return dir === "asc" ? 1 : -1;
      }
      return 0;
    });
  }

  function pick(row: Row, select: Record<string, unknown>): Row {
    return Object.fromEntries(Object.keys(select).map((k) => [k, row[k]]));
  }

  const RELATIONS: Record<string, string[]> = {
    loan: ["entry"],
    entry: ["history", "loan", "insurance"],
  };

  function relation(model: string, row: Row, rel: string, spec: unknown): unknown {
    const s = (spec === true ? {} : spec) as Args;
    if (model === "loan" && rel === "entry") {
      return { ...tables.entry!.find((e) => e.id === row.entryId) };
    }
    if (model === "entry" && rel === "history") {
      const rows = sort(
        tables.entryHistory!.filter((h) => h.entryId === row.id),
        s.orderBy
      );
      return rows.map((h) => (s.select ? pick(h, s.select) : { ...h }));
    }
    if (model === "entry" && rel === "loan") {
      const loan = tables.loan!.find((l) => l.entryId === row.id);
      return loan ? { ...loan } : null;
    }
    if (model === "entry" && rel === "insurance") {
      const insurance = tables.insurance!.find((i) => i.entryId === row.id);
      if (!insurance) return null;
      return s.select ? pick(insurance, s.select) : { ...insurance };
    }
    throw new Error(`fake prisma: unsupported relation ${model}.${rel}`);
  }

  function shape(model: string, row: Row, args?: Args): Row {
    const out: Row = { ...row };
    for (const [rel, spec] of Object.entries(args?.include ?? {})) {
      if (spec) out[rel] = relation(model, row, rel, spec);
    }
    if (!args?.select) return out;
    return Object.fromEntries(
      Object.entries(args.select)
        .filter(([, spec]) => spec)
        .map(([key, spec]) =>
          (RELATIONS[model] ?? []).includes(key)
            ? [key, relation(model, row, key, spec)]
            : [key, out[key]]
        )
    );
  }

  function model(name: string) {
    const rows = () => tables[name]!;
    const find = (args?: Args) =>
      sort(
        rows().filter((r) => matches(name, r, args?.where)),
        args?.orderBy
      );
    const findUnique = async (args: Args) => {
      const row = rows().find((r) => matches(name, r, args.where));
      return row ? shape(name, row, args) : null;
    };
    return {
      findMany: async (args?: Args) =>
        find(args)
          .slice(0, args?.take)
          .map((r) => shape(name, r, args)),
      findFirst: async (args?: Args) => {
        const row = find(args)[0];
        return row ? shape(name, row, args) : null;
      },
      findUnique,
      findUniqueOrThrow: async (args: Args) => {
        const row = await findUnique(args);
        if (!row) throw new Error(`fake prisma: ${name} not found`);
        return row;
      },
      count: async (args?: Args) => find(args).length,
      // Only what the services ask for: `_sum` and `_count` of named columns,
      // both skipping nulls the way SQL's SUM and COUNT(column) do.
      groupBy: async (args: Args) => {
        const groups = new Map<string, Row[]>();
        for (const r of find(args)) {
          const key = JSON.stringify((args.by ?? []).map((k) => r[k]));
          groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        return [...groups.values()].map((members) => {
          const out: Row = Object.fromEntries((args.by ?? []).map((k) => [k, members[0]![k]]));
          if (args._sum) {
            out._sum = Object.fromEntries(
              Object.keys(args._sum).map((f) => {
                const present = members.map((m) => m[f]).filter((v) => v != null);
                return [
                  f,
                  present.length
                    ? present.reduce<Prisma.Decimal>(
                        (sum, v) => sum.plus(v as Prisma.Decimal),
                        new Prisma.Decimal(0)
                      )
                    : null,
                ];
              })
            );
          }
          if (args._count) {
            out._count = Object.fromEntries(
              Object.keys(args._count).map((f) => [f, members.filter((m) => m[f] != null).length])
            );
          }
          return out;
        });
      },
      create: async (args: Args) => {
        const now = tick();
        const row = normalize(name, {
          id: nextId(),
          createdAt: now,
          updatedAt: now,
          ...DEFAULTS[name],
          ...args.data,
        });
        rows().push(row);
        return shape(name, row, args);
      },
      update: async (args: Args) => {
        const row = rows().find((r) => matches(name, r, args.where));
        if (!row) throw new Error(`fake prisma: ${name} to update not found`);
        for (const v of Object.values(args.data ?? {})) {
          if (
            v !== null &&
            typeof v === "object" &&
            !(v instanceof Date) &&
            !(v instanceof Prisma.Decimal)
          ) {
            throw new Error(`fake prisma: atomic update operators are not supported`);
          }
        }
        Object.assign(row, normalize(name, args.data ?? {}), { updatedAt: tick() });
        return shape(name, row, args);
      },
      delete: async (args: Args) => {
        const i = rows().findIndex((r) => matches(name, r, args.where));
        if (i < 0) throw new Error(`fake prisma: ${name} to delete not found`);
        return rows().splice(i, 1)[0]!;
      },
      deleteMany: async (args?: Args) => {
        const doomed = find(args);
        tables[name] = rows().filter((r) => !doomed.includes(r));
        return { count: doomed.length };
      },
    };
  }

  const client = {
    entry: model("entry"),
    entryHistory: model("entryHistory"),
    loan: model("loan"),
    dividend: model("dividend"),
    transaction: model("transaction"),
    insurance: model("insurance"),
    $executeRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      lockCalls.push(values);
      return 1;
    },
    $transaction: async (arg: unknown) =>
      Array.isArray(arg) ? Promise.all(arg) : (arg as (tx: unknown) => unknown)(client),
  };

  // Seeding helpers: write rows directly, bypassing the services.
  function seedEntry(data: Row) {
    const now = tick();
    const row = normalize("entry", {
      id: nextId(),
      createdAt: now,
      updatedAt: now,
      ...DEFAULTS.entry,
      ...data,
    });
    tables.entry!.push(row);
    return row;
  }
  function seedHistory(data: Row) {
    const row = normalize("entryHistory", {
      id: nextId(),
      createdAt: tick(),
      ...DEFAULTS.entryHistory,
      ...data,
    });
    tables.entryHistory!.push(row);
    return row;
  }

  const num = (v: unknown) => (v == null ? null : (v as Prisma.Decimal).toNumber());

  return {
    client,
    tables,
    lockCalls,
    seedEntry,
    seedHistory,
    /** Entry.value as a number. */
    value: (entryId: string) => num(tables.entry!.find((e) => e.id === entryId)?.value),
    /** An entry's history in canonical order as [delta, balance] pairs. */
    ledger: (entryId: string) =>
      sort(
        tables.entryHistory!.filter((h) => h.entryId === entryId),
        [{ createdAt: "asc" }, { id: "asc" }]
      ).map((h) => [num(h.delta), num(h.balance)]),
  };
}

export type FakePrisma = ReturnType<typeof createFakePrisma>;
