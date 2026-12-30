// E11: the guard of the app and the network walls around a worker.
import { request } from "node:http";
import { expect, test } from "@playwright/test";
import { baseUrl, engineExec } from "../helpers/stack.ts";

/** `fetch` cannot set Host, so this uses node:http. */
function getWithHost(host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const sent = request(`${baseUrl}/api/v1/projects`, { headers: { Host: host } }, (reply) => {
      let body = "";
      reply.on("data", (chunk) => (body += chunk));
      reply.on("end", () => resolve({ status: reply.statusCode ?? 0, body }));
    });
    sent.on("error", reject).end();
  });
}

test("E11 foreign_host_403", async () => {
  const own = new URL(baseUrl).host;
  expect((await getWithHost(own)).status).toBe(200);
  const refused = await getWithHost("evil.example:8086");
  expect(refused.status).toBe(403);
  expect(JSON.parse(refused.body).code).toBe("forbidden");
});

test("E11 a worker reaches postgres and neither the app nor the internet", async () => {
  const asWorker = (script: string) =>
    engineExec(["setpriv", "--reuid", "65532", "--regid", "65532", "--clear-groups", "bash", "-c", script]);
  expect(await asWorker("id -u")).toEqual({ code: 0, stdout: "65532\n" });
  const connect = (host: string, port: number) => asWorker(`timeout 5 bash -c 'exec 3<>/dev/tcp/${host}/${port}'`);
  expect((await connect("postgres", 5432)).code).toBe(0);
  expect((await connect("app", 8080)).code).not.toBe(0);
  expect((await connect("1.1.1.1", 443)).code).not.toBe(0);
});
