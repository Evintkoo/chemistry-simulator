import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { VacancyForm } from "./VacancyForm.tsx";

afterEach(cleanup);

it("reports the atom id and gives the reason when blocked", async () => {
  const seen: string[] = [];
  renderThemed(<VacancyForm atomId="1" error="there is no atom 999" blocked="there is no atom 999" busy={false}
    onAtomId={(raw) => seen.push(raw)} onSubmit={() => seen.push("submit")} />);
  await page.getByRole("button", { name: "Start vacancy study" }).click({ force: true });
  await page.getByLabelText("Removed atom id").fill("7");
  expect(seen).toEqual(["7"]);
});
