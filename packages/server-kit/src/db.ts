import postgres from "postgres";

type Types = { int8: number };
export type Sql = postgres.Sql<Types>;
export type Tx = postgres.TransactionSql<Types>;

export function parseInt8(text: string): number {
  const n = Number(text);
  if (!Number.isSafeInteger(n)) throw new RangeError("int8 outside the safe integer range");
  return n;
}

// jsonb parameters are passed with sql.json(value): a string made by JSON.stringify would be encoded twice.
export function connect(url: string, options: { max?: number } = {}): Sql {
  return postgres(url, {
    ...options,
    onnotice: () => {},
    types: { int8: { to: 20, from: [20], serialize: String, parse: parseInt8 } },
  }) as unknown as Sql;
}
