import { afterEach, expect, test } from "vitest";
import { cleanup, render } from "../testdata/render.tsx";
import { NumberFormatProvider, useNumberFormat } from "./numberFormat.tsx";

afterEach(cleanup);

function Show() {
  return <span>{useNumberFormat()}</span>;
}

test("the default is auto and a provider replaces it", () => {
  expect(render(<Show />).container.textContent).toBe("auto");
  const r = render(
    <NumberFormatProvider value="scientific">
      <Show />
    </NumberFormatProvider>,
  );
  expect(r.container.textContent).toBe("scientific");
});
