import { expect, it } from "vitest";
import { download } from "./editionKit.ts";

it("clicks a named link whose object URL is revoked afterwards", async () => {
  let link: { name: string; href: string } | null = null;
  const capture = (e: Event) => {
    const a = e.target as HTMLAnchorElement;
    link = { name: a.download, href: a.href };
    e.preventDefault();
  };
  document.addEventListener("click", capture);
  download(new Blob(["x"]), "a.csv");
  document.removeEventListener("click", capture);
  const seen = link as unknown as { name: string; href: string };
  expect(seen.name).toBe("a.csv");
  await expect(fetch(seen.href)).rejects.toThrow();
});
