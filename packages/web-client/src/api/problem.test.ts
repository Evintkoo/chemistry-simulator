import { describe, expect, it } from "vitest";
import { networkError, parseResponse } from "./problem.ts";

const p = {
  type: "about:blank", title: "t", status: 422, code: "scientific_validation", detail: "d", traceId: "tr1",
  recoverable: true, issues: [{ path: "/a", code: "c", message: "m" }],
};

describe("parseResponse", () => {
  it("turns a problem body into an error", () => {
    expect(parseResponse(422, "application/problem+json", JSON.stringify(p))).toEqual({
      ok: false,
      error: { code: "scientific_validation", status: 422, traceId: "tr1", message: "d", recoverable: true, issues: p.issues },
    });
  });

  it("never passes on a body it does not understand", () => {
    expect(parseResponse(502, "text/html", "<html>secret</html>")).toMatchObject({
      ok: false, error: { code: "unavailable", message: "unexpected response" },
    });
    expect(parseResponse(200, "text/html", "<html></html>")).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(parseResponse(200, "application/json", "{")).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(parseResponse(500, "application/json", "{}")).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(parseResponse(500, null, "")).toMatchObject({ ok: false, error: { recoverable: true } });
  });

  it("reads success bodies", () => {
    expect(parseResponse(204, null, "")).toEqual({ ok: true, value: undefined });
    expect(parseResponse(202, "application/json", '{"jobId":"j"}')).toEqual({ ok: true, value: { jobId: "j" } });
  });

  it("describes a network failure", () => {
    expect(networkError()).toMatchObject({ code: "network", status: null, traceId: null, recoverable: true });
  });

  it("takes a problem body without issues, and refuses JSON that is no problem", () => {
    const { issues: _, ...bare } = p;
    expect(parseResponse(422, "application/problem+json", JSON.stringify({ ...bare, recoverable: "yes" }))).toMatchObject({
      ok: false, error: { issues: [], recoverable: false },
    });
    for (const body of ["null", "3", '{"code":"x"}', '{"code":"x","traceId":"t"}']) {
      expect(parseResponse(422, "application/json", body)).toMatchObject({ ok: false, error: { code: "unavailable" } });
    }
  });
});
