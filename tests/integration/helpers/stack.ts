// The running stack, driven through stack.py. Plan number and address come from the environment.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** BSTUDIO_ROOT is set when this module runs from a bundle (stack.py seed). */
export const ROOT = process.env.BSTUDIO_ROOT ?? fileURLToPath(new URL("../../..", import.meta.url));

export const planNumber = (): string => process.env.BSTUDIO_PLAN ?? "06";

export const baseUrl: string = process.env.BSTUDIO_BASE_URL ?? `http://localhost:${8080 + Number(planNumber())}`;

type Done = { code: number; stdout: string; stderr: string };

function run(args: readonly string[], stdin = ""): Promise<Done> {
  const at = args.indexOf("--");
  const plan = ["--plan", planNumber()];
  // Everything after `--` belongs to the command run by `exec`, so the plan goes before it.
  const argv = at < 0 ? [...args, ...plan] : [...args.slice(0, at), ...plan, ...args.slice(at)];
  return new Promise((resolve, reject) => {
    const child = spawn("python3", [`${ROOT}/tests/integration/stack.py`, ...argv], { cwd: ROOT });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => err.push(b));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
    child.stdin.on("error", () => {}); // the command may exit without reading
    child.stdin.end(stdin);
  });
}

export async function stack(...args: string[]): Promise<string> {
  const done = await run(args);
  if (done.code !== 0) throw new Error(`stack.py ${args.join(" ")} exited ${done.code}: ${done.stderr.trim()}`);
  return done.stdout;
}

/** `stack.py exec`; keys are names in the container, values host paths. A non-zero code is returned, not thrown. */
export async function engineExec(
  argv: readonly string[],
  o: { stdin?: string; put?: Record<string, string>; get?: Record<string, string> } = {},
): Promise<{ code: number; stdout: string }> {
  const flags = [
    ...Object.entries(o.put ?? {}).flatMap(([name, path]) => ["--put", `${name}=${path}`]),
    ...Object.entries(o.get ?? {}).flatMap(([name, path]) => ["--get", `${name}=${path}`]),
  ];
  const done = await run(["exec", ...flags, "--", ...argv], o.stdin);
  if (done.stderr !== "") process.stderr.write(done.stderr);
  return { code: done.code, stdout: done.stdout };
}

/** `stack.py references <file|none>`. */
export async function setReferences(file: string | null): Promise<void> {
  await stack("references", file ?? "none");
}
