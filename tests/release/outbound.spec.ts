// FR-904: the running product sends no packet outside its own Docker networks. A tcpdump sidecar
// shares each long-running container's network namespace from before the stack is ready.
import { readFileSync } from "node:fs";
import { BlockList } from "node:net";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { docker, down, journey, PROJECT, ROOT, shipped, up } from "./compose.ts";

test.describe.configure({ mode: "serial" });

const SERVICES = ["postgres", "app", "engine"];
const NETWORKS = ["appdb", "enginedb", "front"];
const image = (JSON.parse(readFileSync(join(ROOT, "release", "tools.json"), "utf-8")) as { images: { tcpdump: { image: string } } })
  .images.tcpdump.image;
const sidecar = (service: string, kind: "ip" | "dns") => `${PROJECT}-cap-${kind}-${service}`;
const FILTERS = {
  ip: ["-nn", "-l", "-q", "-i", "any", "ip or ip6"],
  // Docker's resolver listens on loopback behind a changed port, so the port says nothing.
  dns: ["-nn", "-l", "-i", "any", "-T", "domain", "udp and dst host 127.0.0.11"],
};

test.afterAll(async () => {
  for (const service of SERVICES) await docker("rm", "-f", sidecar(service, "ip"), sidecar(service, "dns"));
});

async function capture(service: string): Promise<boolean> {
  const id = (await shipped(["ps", "--status", "running", "-q", service])).trim();
  if (id === "") return false;
  for (const kind of ["ip", "dns"] as const) {
    const started = await docker("run", "-d", "--name", sidecar(service, kind), "--network", `container:${id}`,
      "--cap-add", "NET_RAW", "--cap-add", "NET_ADMIN", image, "tcpdump", ...FILTERS[kind]);
    expect(started.code, started.stderr).toBe(0);
  }
  return true;
}

/** `up` in the background; each service gets its sidecars as soon as it runs. */
async function startCaptured(): Promise<void> {
  await down();
  let finished = false;
  const starting = up().finally(() => { finished = true; });
  const waiting = new Set(SERVICES);
  while (waiting.size > 0 && !finished) {
    for (const service of waiting) if (await capture(service)) waiting.delete(service);
    await new Promise((done) => setTimeout(done, 500));
  }
  await starting;
  for (const service of waiting) await capture(service);
}

async function projectSubnets(): Promise<BlockList> {
  const inside = new BlockList();
  inside.addSubnet("127.0.0.0", 8, "ipv4");
  inside.addAddress("::1", "ipv6");
  // Link-scope multicast cannot leave the network it is sent on.
  inside.addSubnet("224.0.0.0", 24, "ipv4");
  inside.addSubnet("ff02::", 16, "ipv6");
  for (const name of NETWORKS) {
    const [network] = JSON.parse((await docker("network", "inspect", `${PROJECT}_${name}`)).stdout) as { IPAM: { Config: { Subnet: string }[] } }[];
    for (const { Subnet } of network.IPAM.Config) {
      const [address, bits] = Subnet.split("/");
      inside.addSubnet(address, Number(bits), address.includes(":") ? "ipv6" : "ipv4");
    }
  }
  return inside;
}

/** The destination address of one `tcpdump -nn -q` line, without its port. */
function destination(line: string): { address: string; family: "ipv4" | "ipv6" } | null {
  const found = /\b(IP6?) \S+ > (\S+?):(?:\s|$)/.exec(line);
  if (found === null) return null;
  const [, family, target] = found;
  if (family === "IP") return { address: target.split(".").slice(0, 4).join("."), family: "ipv4" };
  return { address: target.split(".")[0], family: "ipv6" };
}

async function observed(): Promise<{ inside: Record<string, number>; outbound: string[]; names: string[] }> {
  const subnets = await projectSubnets();
  const inside: Record<string, number> = {};
  const outbound: string[] = [];
  const names: string[] = [];
  for (const service of SERVICES) {
    inside[service] = 0;
    const text = (await docker("logs", sidecar(service, "ip"))).stdout;
    for (const line of text.split("\n")) {
      const to = destination(line);
      if (to === null) continue;
      if (!subnets.check(to.address, to.family)) outbound.push(`${service}: ${line}`);
      else if (!to.address.startsWith("127.") && to.address !== "::1") inside[service]++;
    }
    const queries = (await docker("logs", sidecar(service, "dns"))).stdout;
    for (const [, name] of queries.matchAll(/\b(?:A|AAAA)\? (\S+?)\.? \(/g)) names.push(name);
  }
  return { inside, outbound, names };
}

test("T-S11 no outbound packet", async () => {
  test.setTimeout(30 * 60 * 1000);
  await startCaptured();
  await journey();
  await new Promise((done) => setTimeout(done, 3000));
  const seen = await observed();
  for (const service of SERVICES) expect(seen.inside[service], `${service} captured nothing`).toBeGreaterThan(0);
  expect(seen.outbound).toEqual([]);
  expect(seen.names.length).toBeGreaterThan(0);
  expect(seen.names.filter((n) => !["postgres", "app", "engine"].includes(n))).toEqual([]);
});

test("the capture sees a packet that is sent out (F3)", async () => {
  const fetched = await docker("exec", (await shipped(["ps", "-q", "app"])).trim(), "deno", "eval",
    'await fetch("http://192.0.2.1", { signal: AbortSignal.timeout(3000) }).catch(() => {});');
  expect(fetched.code, fetched.stderr).toBe(0);
  await expect.poll(async () => (await observed()).outbound.join("\n"), { timeout: 30_000 }).toContain("192.0.2.1");
});
