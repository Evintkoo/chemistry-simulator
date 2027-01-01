// The scheduler with a hook: the first time it passes checkpoint HOOK_AT it runs the shell command HOOK and waits for
// it. Test code, so the production entry point has no switch.
import { main } from "../main.ts";

const at = Deno.env.get("HOOK_AT");
let ran = false;
await main(Deno.env.toObject(), (passed) => {
  if (passed !== at || ran) return;
  ran = true;
  new Deno.Command("/bin/sh", { args: ["-c", Deno.env.get("HOOK")!] }).outputSync();
});
