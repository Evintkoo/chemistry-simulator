import assert from "node:assert/strict";
import { directoryBytes, parseOomKills, parseVmHwm } from "./supervisor.ts";

Deno.test("parseOomKills reads the oom_kill counter", () => {
  assert.equal(parseOomKills("low 0\nhigh 0\nmax 3\noom 2\noom_kill 7\noom_group_kill 1\n"), 7);
  assert.equal(parseOomKills("oom 2\noom_group_kill 1\n"), 0);
  assert.equal(parseOomKills(""), 0);
});

Deno.test("parseVmHwm gives whole MiB, rounded up", () => {
  assert.equal(parseVmHwm("Name:\tw\nVmHWM:\t    2048 kB\n"), 2);
  assert.equal(parseVmHwm("VmHWM:\t2049 kB\n"), 3);
  assert.equal(parseVmHwm("Name:\tw\nState:\tZ (zombie)\n"), null);
});

Deno.test("directoryBytes goes on past files that vanish during the walk", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/sub`);
    for (let i = 0; i < 100; i++) await Deno.writeFile(`${dir}/${i % 2 ? "sub/" : ""}keep${i}`, new Uint8Array(1000));
    let stop = false;
    const churn = (async () => {
      while (!stop) {
        for (let i = 0; i < 100; i++) await Deno.writeTextFile(`${dir}/gone${i}`, "");
        for (let i = 0; i < 100; i++) await Deno.remove(`${dir}/gone${i}`);
      }
    })();
    try {
      // The empty churn files add nothing, so every walk must count exactly the files that stay.
      for (let walk = 0; walk < 200; walk++) assert.equal(await directoryBytes(dir), 100_000);
    } finally {
      stop = true;
      await churn;
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("directoryBytes does not follow links and counts a missing directory as empty", async () => {
  const dir = await Deno.makeTempDir();
  const outside = await Deno.makeTempFile();
  try {
    await Deno.writeFile(outside, new Uint8Array(5000));
    await Deno.symlink(outside, `${dir}/link`);
    await Deno.writeFile(`${dir}/own`, new Uint8Array(7));
    assert.equal(await directoryBytes(dir), 7);
    assert.equal(await directoryBytes(`${dir}/absent`), 0);
  } finally {
    await Deno.remove(dir, { recursive: true });
    await Deno.remove(outside);
  }
});
