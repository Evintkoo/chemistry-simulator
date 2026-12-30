import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { keys, sendOnce } from "@bstudio/web-client";
import { download, figureName } from "../../../app/editionKit.ts";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useArtifactClient, useCapabilities, useConnectivity, useMeshClient } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import {
  fieldFigure, fieldFlow, fieldIdOf, fieldPanel, fieldPoll, sourceFlow, sourcePanel, submitFieldFlow, type FieldSearch,
} from "../model/fieldPage.ts";
import { computeMeshes, replacer, surfaceState } from "../model/meshes.ts";
import { toViewState } from "../model/result.ts";
import { currentTheme } from "../ui/ElectronicFieldViewport.tsx";
import { FieldRunView } from "../ui/FieldRunView.tsx";

export default function FieldRun({ run }: { run: AttemptSnapshot }) {
  const api = useApi();
  const client = useArtifactClient();
  const mesher = useMeshClient();
  const caps = useCapabilities();
  const net = useConnectivity();
  const action = useAction();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as FieldSearch;
  const [replace] = useState(replacer);
  const [intents] = useState(() => new Map<string, string>());
  const fieldId = fieldIdOf(run, search);
  const source = useFlow(useMemo(() => sourceFlow(run), [run.id, run.state]));
  const field = useQuery({
    queryKey: keys.item("quantum", "field", fieldId ?? "none", 0),
    queryFn: ({ signal }) => runFlow((e) => perform(api, client, e, signal), fieldFlow(fieldId!)),
    refetchInterval: (q) => fieldPoll(q.state.data),
    enabled: fieldId !== null,
    gcTime: 0,
  });
  const shown = fieldPanel(fieldId, toViewState(field), search);
  const mesh = useQuery({
    queryKey: keys.item("quantum", "mesh", fieldId ?? "none", shown.iso),
    queryFn: () => computeMeshes(mesher, api.log, fieldId!, shown.request!, replace()),
    enabled: shown.request !== null,
    staleTime: Infinity,
    gcTime: 0,
  });
  const theme = currentTheme();
  const setView = (patch: FieldSearch) => void navigate({ to: ".", search: { ...search, ...patch } as never, replace: true });

  return (
    <FieldRunView
      {...sourcePanel(run, source, caps.data, net, search, {
        busy: action.busy,
        error: action.error,
        onReload: action.reload,
        onSubmit: (options) => void action.run(
          () => sendOnce(intents, `field:${run.id}:${JSON.stringify(options)}`, (key) =>
            runFlow(keeping(key, (e) => perform(api, client, e)), submitFieldFlow(run, options, key))),
          (id) => setView({ field: id, iso: undefined, slice: undefined }),
        ),
      })}
      field={shown.field} view={shown.view} surfaces={surfaceState(mesh.data, mesh.isError, theme)}
      theme={theme} onIso={(iso) => setView({ iso })} onAxis={(axis) => setView({ axis, slice: undefined })}
      onSlice={(slice) => setView({ slice })} onReload={action.reload}
      onFigure={(figure, data) => {
        const file = fieldFigure(figure, shown.view!);
        api.log.debug("client_figure_exported", { code: file.ext, route: "/quantum/runs/:aid" });
        download(data, figureName(fieldId!, file.figure, file.ext));
      }}
    />
  );
}
