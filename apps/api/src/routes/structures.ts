import {
  API_PREFIX,
  type CanonicalStructure,
  type CreateStructureRequest,
  type Edition,
  type ImportOptions,
  type ImportPreview,
  type StructureRevision,
} from "@bstudio/contracts";
import { createHash } from "node:crypto";
import { canonicalize, type Json, sha256Hex } from "@bstudio/domain-core/base";
import { MAX_FILE_BYTES, parseStructure, validateStructure } from "@bstudio/domain-core/structure";
import { lockStoreShared, makeStoreDir, placeFile, Refusal, refuse } from "@bstudio/server-kit";
import { isUuid, MAX_IMPORT_BYTES, type Mount, uuidParam } from "../app.ts";
import { check, jsonBody, multipartParts, parseJson, readLimited, release } from "../body.ts";
import { lockProject } from "./projects.ts";

export const atomCount = (s: CanonicalStructure): number =>
  s.schema === "structure.materials/1"
    ? (s as { atoms: { ids: unknown[] } }).atoms.ids.length
    : (s as { atoms: unknown[] }).atoms.length;

export const structureUnits = (edition: Edition): string => edition === "materials" ? "lj_reduced" : "atomic";

function parse(bytes: Uint8Array, options: ImportOptions, edition: Edition) {
  const parsed = parseStructure(bytes, options);
  if (!parsed.ok) throw new Refusal(parsed.error);
  if (parsed.value.structure.schema !== `structure.${edition}/1`) {
    refuse("validation", "the file format does not fit the edition of the project");
  }
  return parsed.value;
}

export const structures: Mount = (app, deps) => {
  const { sql, config } = deps;
  app.post(`${API_PREFIX}/projects/:pid/imports`, async (c) => {
    const id = uuidParam(c, "pid");
    const type = c.req.header("content-type") ?? "";
    const body = await readLimited(c.req.raw, MAX_IMPORT_BYTES);
    try {
      const form = multipartParts(body, type);
      const file = form.get("file");
      const optionsPart = form.get("options");
      if (file === undefined || file.filename === null || optionsPart === undefined || optionsPart.filename !== null) {
        refuse("validation", "the form needs `file` and `options`");
      }
      const bytes = file.bytes;
      if (bytes.length > MAX_FILE_BYTES) refuse("payload_too_large", "the file is larger than 64 MiB");
      const options = check<ImportOptions>("import-options", parseJson(new TextDecoder().decode(optionsPart.bytes)));

      const preview = await sql.begin(async (tx) => {
        const { edition } = await lockProject(tx, id, true);
        const { structure, warnings } = parse(bytes, options, edition);
        const importId = crypto.randomUUID();
        await makeStoreDir(`${config.dataDir}/imports`);
        await makeStoreDir(`${config.dataDir}/imports/${id}`);
        const path = `${config.dataDir}/imports/${id}/${importId}`;
        await Deno.writeFile(path, bytes, { createNew: true });
        await Deno.chmod(path, 0o640);
        return {
          importId,
          // node:crypto reads the view in place; Web Crypto would need a copy.
          originalSha256: createHash("sha256").update(bytes).digest("hex"),
          structure,
          atomCount: atomCount(structure),
          warnings,
        } satisfies ImportPreview;
      });
      return c.json(preview as ImportPreview);
    } finally {
      release(body);
    }
  });

  app.post(`${API_PREFIX}/projects/:pid/structures`, async (c) => {
    const id = uuidParam(c, "pid");
    const request = await jsonBody<CreateStructureRequest>(c, "create-structure");
    // A small request, but the staged file is read and parsed again: take a place before a database connection.
    const done = request.source === "import" ? await deps.large!.acquire() : () => {};
    let original: { bytes: Uint8Array<ArrayBuffer>; redistributable: boolean } | null = null;
    const work = sql.begin(async (tx) => {
      const { edition } = await lockProject(tx, id, true);
      const parentId = request.parentId;
      if (parentId !== null) {
        const [parent] = isUuid(parentId)
          ? await tx`select 1 from app.structure_revisions where project_id = ${id} and id = ${parentId}`
          : [];
        if (parent === undefined) refuse("not_found", "parent structure not found");
      }
      let structure: CanonicalStructure;
      if (request.source === "import") {
        if (!isUuid(request.importId)) refuse("not_found", "import not found");
        let bytes: Uint8Array<ArrayBuffer>;
        try {
          bytes = await Deno.readFile(`${config.dataDir}/imports/${id}/${request.importId}`);
        } catch (e) {
          if (e instanceof Deno.errors.NotFound) refuse("not_found", "import not found");
          throw e;
        }
        // Parsed again from the stored bytes, never taken from the client's preview.
        structure = parse(bytes, request.options, edition).structure;
        original = { bytes, redistributable: request.options.redistribution !== "restricted" };
      } else {
        structure = check<CanonicalStructure>(`structure-${edition}`, request.structure);
        const issues = validateStructure(structure);
        if (issues.length > 0) refuse("scientific_validation", "the structure is not valid", issues);
      }
      const text = canonicalize(structure as unknown as Json);
      if (!text.ok) throw new Refusal(text.error);
      const canonical = new TextEncoder().encode(text.value);
      const sha256 = await sha256Hex(canonical);
      let originalSha256: string | null = null;
      if (original !== null) {
        await lockStoreShared(tx);
        const placed = await placeFile(tx, config.dataDir, ReadableStream.from([original.bytes]));
        if (!placed.ok) throw new Refusal(placed.error);
        originalSha256 = placed.value.sha256;
      }
      const units = structureUnits(edition);
      const count = atomCount(structure);
      const [row] = await tx<{ id: string; created_at: Date }[]>`
        insert into app.structure_revisions (project_id, parent_id, sha256, canonical, atom_count, units, original_sha256, original_redistributable)
        values (${id}, ${parentId}, ${sha256}, ${canonical}, ${count}, ${units}, ${originalSha256}, ${original?.redistributable ?? true})
        returning id, created_at`;
      return {
        id: row.id,
        parentId,
        sha256,
        atomCount: count,
        createdAt: row.created_at.toISOString(),
        projectId: id,
        units,
        structure,
      } satisfies StructureRevision;
    });
    try {
      return c.json(await work as StructureRevision, 201);
    } finally {
      if (original !== null) release((original as { bytes: Uint8Array<ArrayBuffer> }).bytes);
      done();
    }
  });

  app.get(`${API_PREFIX}/structures/:rid`, async (c) => {
    const id = uuidParam(c, "rid");
    const [row] = await sql<
      {
        id: string;
        project_id: string;
        parent_id: string | null;
        sha256: string;
        canonical: Uint8Array;
        atom_count: number;
        units: string;
        created_at: Date;
      }[]
    >`select s.id, s.project_id, s.parent_id, s.sha256, s.canonical, s.atom_count, s.units, s.created_at
        from app.structure_revisions s join app.projects p on p.id = s.project_id
       where s.id = ${id} and p.deleted_at is null`;
    if (row === undefined) refuse("not_found", "structure not found");
    return c.json(
      {
        id: row.id,
        parentId: row.parent_id,
        sha256: row.sha256,
        atomCount: row.atom_count,
        createdAt: row.created_at.toISOString(),
        projectId: row.project_id,
        units: row.units,
        structure: JSON.parse(new TextDecoder().decode(row.canonical)) as CanonicalStructure,
      } satisfies StructureRevision,
    );
  });
};
