// A run's setup in a list: "256 atoms · T 1.4". Read only once the row has been on screen.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Edition } from "@bstudio/contracts";
import { useApi } from "../../../app/providers.tsx";
import { runFilesQuery } from "../../projects/api/queries.ts";
import { setupLine } from "../../projects/model/simulations.ts";

export function SetupOfRun({ id, edition }: { readonly id: string; readonly edition: Edition }) {
  const api = useApi();
  const row = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = row.current;
    if (!node || seen) return;
    const watch = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setSeen(true); });
    watch.observe(node);
    return () => watch.disconnect();
  }, [seen]);
  const files = useQuery({ ...runFilesQuery(api, { id, edition }), enabled: seen });
  const line = setupLine(undefined, files.data?.config);
  return <span ref={row} className="compare-setup">{line || "Reading the setup…"}</span>;
}
