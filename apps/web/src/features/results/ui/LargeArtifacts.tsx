// The artifacts too large to link to, each read in parts and saved when asked for.
import { useState } from "react";
import type { ArtifactInfo } from "@bstudio/contracts";
import { Button, Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { download } from "../../../app/editionKit.ts";
import { RouteError } from "../../../app/errors.tsx";
import { artifactWindows, fetchArtifact, type Window } from "../model/artifactDownload.ts";

export function LargeArtifacts({ artifacts, url }: {
  readonly artifacts: readonly ArtifactInfo[];
  url(id: string, window: Window): string;
}) {
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  if (artifacts.length === 0) return null;
  const save = async (a: ArtifactInfo) => {
    setReading(a.id);
    setError(null);
    const got = await fetchArtifact(artifactWindows(a), (w) => url(a.id, w));
    setReading(null);
    if (got.ok) download(got.value, a.name);
    else setError(got.error);
  };
  return (
    <section className="ui-panel ui-stack" aria-label="Large artifacts">
      <h2>Large artifacts</h2>
      {artifacts.map((a) => (
        <Button key={a.id} variant="secondary" busy={reading === a.id} onPress={() => void save(a)}>Download {a.name}</Button>
      ))}
      {reading === null ? null : <Spinner label="Reading the artifact" />}
      {error ? <RouteError error={error} /> : null}
    </section>
  );
}
