import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { compare } from "../testdata/organisms.ts";
import { ComparePanel } from "./ComparePanel.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("incompatible runs list reasons and show no result", () => {
  const { container } = renderThemed(
    <ComparePanel {...compare} incompatible={[{ code: "model", message: "Sigma differs" }]}>
      <table />
    </ComparePanel>,
  );
  expect(container.textContent).toContain("Sigma differs");
  expect(container.querySelector("table")).toBeNull();
});

test("a partial candidate shows its badge and compatible results show", () => {
  const { container } = renderThemed(
    <ComparePanel {...compare}>
      <table />
    </ComparePanel>,
  );
  expect(container.textContent).toContain("Partial");
  expect(container.textContent).not.toContain("Accepted");
  expect(container.querySelector("table")).not.toBeNull();
});
