import { expect, it } from "vitest";
import { buildRequest, queryString } from "./request.ts";

it("sets the headers a mutation needs", () => {
  expect(buildRequest({ method: "PUT", path: "/x", ifMatch: 0 }).init.headers).toMatchObject({ "If-Match": "0" });
  expect(buildRequest({ method: "POST", path: "/x", idempotencyKey: "k" }).init.headers).toMatchObject({ "Idempotency-Key": "k" });
  expect(buildRequest({ method: "PATCH", path: "/x", ifMatch: 3 }).init.headers).toMatchObject({ "If-Match": "3" });
});

it("sends JSON, and leaves the multipart type to the browser", () => {
  const json = buildRequest({ method: "POST", path: "/x", body: { a: 1 } });
  expect(json.url).toBe("/x");
  expect(json.init.body).toBe('{"a":1}');
  expect(json.init.headers).toEqual({ "Content-Type": "application/json" });
  const form = new FormData();
  const multipart = buildRequest({ method: "POST", path: "/x", body: form });
  expect(multipart.init.body).toBe(form);
  expect(multipart.init.headers).toEqual({});
});

it("leaves out absent query values", () => {
  expect(queryString({ a: 1, b: undefined, c: false })).toBe("?a=1&c=false");
  expect(queryString({})).toBe("");
});
