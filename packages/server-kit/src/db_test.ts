/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { connect, parseInt8 } from "./db.ts";

Deno.test("int8 is a safe integer or an error", async () => {
  assert.equal(parseInt8("9007199254740991"), 9007199254740991);
  assert.throws(() => parseInt8("9007199254740992"), RangeError);
  const sql = connect(Deno.env.get("DATABASE_URL")!, { max: 1 });
  try {
    const [row] = await sql<{ n: number }[]>`select 9007199254740991::int8 as n`;
    assert.equal(row.n, 9007199254740991);
    await assert.rejects(Promise.resolve(sql`select 9007199254740992::int8 as n`), RangeError);
  } finally {
    await sql.end();
  }
});
