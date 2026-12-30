// Every constraint and trigger of schema `app` is violated once; the inventory fails on one that is not listed.
import assert from "node:assert/strict";
import { makeWorld } from "./helpers/world.ts";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [P, P2, S, R, ST, J, A] = [1, 2, 3, 4, 5, 6, 7].map(id);
const q = (text: string) => `'${text}'`;
const SHA = q("a".repeat(64));

type Row = Record<string, string>;

/** One valid row per table, with keys no fixture uses. */
const VALID: Record<string, Row> = {
  projects: { id: q(id(100)), edition: q("materials"), name: q("n") },
  structure_revisions: {
    id: q(id(101)),
    project_id: q(P),
    sha256: SHA,
    canonical: q("\\x00"),
    atom_count: "1",
    units: q("u"),
  },
  recipe_revisions: {
    id: q(id(102)),
    project_id: q(P),
    structure_id: q(S),
    action: q("md"),
    config: q("\\x00"),
    config_sha256: SHA,
    estimate: q("{}"),
    memory_budget_mib: "1",
  },
  studies: {
    id: q(id(103)),
    project_id: q(P),
    kind: q("sweep"),
    plan: q("{}"),
    idempotency_key: q("study-new-1"),
    request_sha256: q("r"),
  },
  jobs: { id: q(id(104)), project_id: q(P), recipe_id: q(R), idempotency_key: q("job-new-01"), request_sha256: q("r") },
  attempts: { id: q(id(105)), job_id: q(J), attempt_no: "2", state: q("cancelled") },
  events: { attempt_id: q(A), seq: "2", kind: q("phase"), body: q("{}") },
  artifacts: {
    id: q(id(106)),
    attempt_id: q(A),
    name: q("b"),
    kind: q("k"),
    sha256: SHA,
    bytes: "0",
    block_sha256: q("{}"),
    validity: q("partial"),
  },
  verifications: {
    gate: q("g2"),
    dataset_version: q("1"),
    input_sha256: q("i"),
    engine_digest: q("e"),
    tolerance: "1",
    status: q("pass"),
    citation: q("c"),
  },
  comparisons: { id: q(id(107)), attempt_ids: q("{}"), result: q("{}") },
  exports: { id: q(id(108)), attempt_ids: q("{}"), idempotency_key: q("export-new1"), request_sha256: q("r") },
  drafts: { project_id: q(P2), body: q("{}") },
  preferences: { id: "1", value: q("{}") },
};

const insert = (table: string, change: Row = {}) => {
  const row = { ...VALID[table], ...change };
  return `insert into app.${table} (${Object.keys(row).join(", ")}) values (${Object.values(row).join(", ")})`;
};

const UNIQUE = "23505", CHECK = "23514", FOREIGN = "23503", NOT_NULL = "23502";

/** constraint -> [table, violating statement, SQLSTATE] */
const VIOLATIONS: Record<string, [string, string, string]> = {};
const add = (table: string, name: string, code: string, change: Row) =>
  VIOLATIONS[name] = [table, insert(table, change), code];

add("projects", "projects_pkey", UNIQUE, { id: q(P) });
add("projects", "projects_check", CHECK, { deleted_at: "clock_timestamp()" });
add("projects", "projects_edition_check", CHECK, { edition: q("other") });
add("projects", "projects_name_check", CHECK, { name: q("n".repeat(201)) });
add("structure_revisions", "structure_revisions_pkey", UNIQUE, { id: q(S) });
add("structure_revisions", "structure_revisions_atom_count_check", CHECK, { atom_count: "32769" });
add("structure_revisions", "structure_revisions_sha256_check", CHECK, { sha256: q("A".repeat(64)) });
add("structure_revisions", "structure_revisions_original_sha256_check", CHECK, { original_sha256: q("a".repeat(63)) });
add("structure_revisions", "structure_revisions_project_id_fkey", FOREIGN, { project_id: q(id(999)) });
add("structure_revisions", "structure_revisions_project_id_parent_id_fkey", FOREIGN, { project_id: q(P2), parent_id: q(S) });
add("recipe_revisions", "recipe_revisions_pkey", UNIQUE, { id: q(R) });
add("recipe_revisions", "recipe_revisions_config_sha256_check", CHECK, { config_sha256: q("x") });
add("recipe_revisions", "recipe_revisions_memory_budget_mib_check", CHECK, { memory_budget_mib: "4097" });
add("recipe_revisions", "recipe_revisions_project_id_structure_id_fkey", FOREIGN, { project_id: q(P2) });
add("studies", "studies_pkey", UNIQUE, { id: q(ST) });
add("studies", "studies_idempotency_key_check", CHECK, { idempotency_key: q("k".repeat(7)) });
add("studies", "studies_idempotency_key_key", UNIQUE, { idempotency_key: q("study-key-1") });
add("studies", "studies_kind_check", CHECK, { kind: q("scan") });
add("studies", "studies_project_id_fkey", FOREIGN, { project_id: q(id(999)) });
add("jobs", "jobs_pkey", UNIQUE, { id: q(J) });
add("jobs", "jobs_idempotency_key_check", CHECK, { idempotency_key: q("k".repeat(129)) });
add("jobs", "jobs_idempotency_key_key", UNIQUE, { idempotency_key: q("job-key-01") });
add("jobs", "jobs_project_id_recipe_id_fkey", FOREIGN, { project_id: q(P2) });
add("jobs", "jobs_project_id_study_id_fkey", FOREIGN, { study_id: q(id(999)) });
// The (project_id, id) keys are proved by their composite foreign keys: a reference into another project finds nothing.
VIOLATIONS.structure_revisions_project_id_id_key = [
  "structure_revisions",
  insert("recipe_revisions", { project_id: q(P2) }),
  FOREIGN,
];
VIOLATIONS.recipe_revisions_project_id_id_key = ["recipe_revisions", insert("jobs", { project_id: q(P2) }), FOREIGN];
VIOLATIONS.studies_project_id_id_key = ["studies", insert("jobs", { study_id: q(id(999)) }), FOREIGN];
add("attempts", "attempts_pkey", UNIQUE, { id: q(A) });
add("attempts", "attempts_job_id_attempt_no_key", UNIQUE, { attempt_no: "1" });
add("attempts", "attempts_request_key_key", UNIQUE, { request_key: q("request-key-1") });
add("attempts", "attempts_request_key_check", CHECK, { request_key: q("short") });
add("attempts", "attempts_state_check", CHECK, { state: q("done") });
add("attempts", "attempts_validity_check", CHECK, { validity: q("good") });
add("attempts", "attempts_check", CHECK, { state: q("succeeded"), cancel_requested_at: "clock_timestamp()" });
add("attempts", "attempts_check1", CHECK, { validity: q("accepted") });
add("attempts", "attempts_check2", CHECK, { state: q("failed"), validity: q("partial") });
add("attempts", "attempts_job_id_fkey", FOREIGN, { job_id: q(id(999)) });
add("attempts", "attempts_resume_of_fkey", FOREIGN, { resume_of: q(id(999)) });
add("events", "events_pkey", UNIQUE, { seq: "1" });
add("events", "events_kind_check", CHECK, { kind: q("log") });
add("events", "events_body_check", CHECK, { body: "jsonb_build_object('a', repeat(md5(random()::text), 600))" });
add("events", "events_attempt_id_fkey", FOREIGN, { attempt_id: q(id(999)) });
add("artifacts", "artifacts_pkey", UNIQUE, { id: q(id(8)), name: q("c") });
add("artifacts", "artifacts_attempt_id_name_key", UNIQUE, { name: q("a") });
add("artifacts", "artifacts_bytes_check", CHECK, { bytes: "-1" });
add("artifacts", "artifacts_name_check", CHECK, { name: q("..") });
add("artifacts", "artifacts_sha256_check", CHECK, { sha256: q("g".repeat(64)) });
add("artifacts", "artifacts_validity_check", CHECK, { validity: q("good") });
add("artifacts", "artifacts_attempt_id_fkey", FOREIGN, { attempt_id: q(id(999)) });
add("verifications", "verifications_pkey", UNIQUE, { gate: q("g1") });
add("verifications", "verifications_status_check", CHECK, { status: q("skip") });
add("comparisons", "comparisons_pkey", UNIQUE, { id: q(id(9)) });
add("exports", "exports_pkey", UNIQUE, { id: q(id(10)) });
add("exports", "exports_idempotency_key_check", CHECK, { idempotency_key: q("k".repeat(7)) });
add("exports", "exports_idempotency_key_key", UNIQUE, { idempotency_key: q("export-key-1") });
add("exports", "exports_state_check", CHECK, { state: q("done") });
add("drafts", "drafts_pkey", UNIQUE, { project_id: q(P) });
add("drafts", "drafts_body_check", CHECK, { body: "to_jsonb(repeat('x', 16777216))" });
add("drafts", "drafts_project_id_fkey", FOREIGN, { project_id: q(id(999)) });
add("preferences", "preferences_pkey", UNIQUE, {});
add("preferences", "preferences_id_check", CHECK, { id: "2" });

const NOT_NULLS = [
  "projects.id projects.edition projects.name projects.row_version projects.created_at",
  "structure_revisions.id structure_revisions.project_id structure_revisions.sha256 structure_revisions.canonical",
  "structure_revisions.atom_count structure_revisions.units structure_revisions.original_redistributable structure_revisions.created_at",
  "recipe_revisions.id recipe_revisions.project_id recipe_revisions.structure_id recipe_revisions.action recipe_revisions.config",
  "recipe_revisions.config_sha256 recipe_revisions.inputs recipe_revisions.estimate recipe_revisions.memory_budget_mib recipe_revisions.created_at",
  "studies.id studies.project_id studies.kind studies.plan studies.idempotency_key studies.request_sha256 studies.created_at",
  "jobs.id jobs.project_id jobs.recipe_id jobs.idempotency_key jobs.request_sha256 jobs.created_at",
  "attempts.id attempts.job_id attempts.attempt_no attempts.state attempts.seq attempts.created_at",
  "events.attempt_id events.seq events.kind events.at events.body",
  "artifacts.id artifacts.attempt_id artifacts.name artifacts.kind artifacts.sha256 artifacts.bytes artifacts.block_sha256 artifacts.validity",
  "verifications.gate verifications.dataset_version verifications.input_sha256 verifications.engine_digest verifications.tolerance",
  "verifications.status verifications.citation",
  "comparisons.id comparisons.attempt_ids comparisons.result comparisons.created_at",
  "exports.id exports.attempt_ids exports.idempotency_key exports.request_sha256 exports.state exports.attempts exports.created_at",
  "drafts.project_id drafts.body drafts.row_version drafts.updated_at",
  "preferences.id preferences.value preferences.row_version",
].join(" ").split(" ");

for (const column of NOT_NULLS) {
  const [table, name] = column.split(".");
  add(table, `${table}_${name}_not_null`, NOT_NULL, { [name]: "null" });
}

const TRIGGERS = ["structure_guard", "recipe_guard", "attempt_guard"];
const TERMINAL = ["succeeded", "failed", "cancelled", "interrupted", "nonconverged"];

const FIXTURES = [
  insert("projects", { id: q(P) }),
  insert("projects", { id: q(P2) }),
  insert("structure_revisions", { id: q(S) }),
  insert("recipe_revisions", { id: q(R) }),
  insert("studies", { id: q(ST), idempotency_key: q("study-key-1") }),
  insert("jobs", { id: q(J), idempotency_key: q("job-key-01") }),
  insert("attempts", { id: q(A), attempt_no: "1", state: q("queued"), request_key: q("request-key-1") }),
  insert("events", { seq: "1" }),
  insert("artifacts", { id: q(id(8)), name: q("a") }),
  insert("verifications", { gate: q("g1") }),
  insert("comparisons", { id: q(id(9)) }),
  insert("exports", { id: q(id(10)), idempotency_key: q("export-key-1") }),
  insert("drafts", { project_id: q(P) }),
  ...TERMINAL.map((state, i) =>
    insert("attempts", {
      id: q(id(20 + i)),
      attempt_no: String(10 + i),
      state: q(state),
      validity: ["failed", "interrupted"].includes(state) ? q("invalid") : "null",
    })
  ),
];

Deno.test("every constraint and trigger refuses its violation", async () => {
  const world = await makeWorld(import.meta.url);
  const { sql } = world;
  const refused = (statement: string, code: string, name: string) =>
    assert.rejects(Promise.resolve(sql.unsafe(statement)), (e: { code: string }) => {
      assert.equal(e.code, code, `${name}: ${e}`);
      return true;
    }, name);
  try {
    for (const statement of FIXTURES) await sql.unsafe(statement);
    for (const [name, [, statement, code]] of Object.entries(VIOLATIONS)) await refused(statement, code, name);
    // The same rows without the violation are accepted.
    for (const table of Object.keys(VALID)) {
      if (table === "preferences") continue;
      const rollback = new Error("rollback");
      await assert.rejects(
        sql.begin(async (tx) => {
          await tx.unsafe(insert(table));
          throw rollback;
        }),
        rollback,
        table,
      );
    }
    await refused(insert("attempts", { state: q("running") }), UNIQUE, "attempts_one_live");

    await refused(`update app.structure_revisions set units = 'v'`, "55000", "structure_guard update");
    await refused(`delete from app.structure_revisions`, "55000", "structure_guard delete");
    await refused(`update app.recipe_revisions set action = 'mc'`, "55000", "recipe_guard update");
    await refused(`delete from app.recipe_revisions`, "55000", "recipe_guard delete");
    for (const table of ["structure_revisions", "recipe_revisions"]) {
      await assert.rejects(
        sql.begin(async (tx) => {
          await tx`select set_config('bstudio.purge', 'on', true)`;
          await tx.unsafe(`update app.${table} set created_at = clock_timestamp()`);
        }),
        { code: "55000" },
      );
    }
    for (const [i, state] of TERMINAL.entries()) {
      await refused(`update app.attempts set wall_ms = 1 where id = ${q(id(20 + i))}`, "55000", `attempt_guard ${state}`);
    }
    await sql`update app.attempts set cancel_requested_at = clock_timestamp() where id = ${A}`;
    await refused(`update app.attempts set cancel_requested_at = null where id = ${q(A)}`, "55000", "attempt_guard cancel");

    const constraints = await sql<{ name: string }[]>`
      select c.conname as name from pg_constraint c join pg_namespace n on n.oid = c.connamespace
       where n.nspname = 'app' and c.conrelid <> 'app.schema_migrations'::regclass`;
    assert.deepEqual(constraints.map((c) => c.name).sort(), Object.keys(VIOLATIONS).sort());
    const triggers = await sql<{ name: string }[]>`
      select t.tgname as name from pg_trigger t join pg_class r on r.oid = t.tgrelid join pg_namespace n on n.oid = r.relnamespace
       where n.nspname = 'app' and not t.tgisinternal`;
    assert.deepEqual(triggers.map((t) => t.name).sort(), [...TRIGGERS].sort());

    const coverage = Deno.env.get("BSTUDIO_COVERAGE_DIR");
    if (coverage) {
      const test = ["tests/backend/schema_test.ts"];
      await Deno.writeTextFile(
        `${coverage}/constraints.json`,
        JSON.stringify([
          ...Object.entries(VIOLATIONS).map(([name, [table]]) => ({ name, table, violated_by: test })),
          { name: "structure_guard", table: "structure_revisions", violated_by: test },
          { name: "recipe_guard", table: "recipe_revisions", violated_by: test },
          { name: "attempt_guard", table: "attempts", violated_by: test },
        ]),
      );
    }
  } finally {
    await world.close();
  }
});
