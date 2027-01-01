// The ended run on the stage: the molecule, and its density or frontier orbitals one click away.
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { Button, SegmentedControl, StatTile, ValidityBadge, VALIDITY_WORDS } from "@bstudio/ui";
import { captionPng } from "@bstudio/ui-science";
import { keys, sendOnce } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import type { ReplayProps } from "../../../app/editionRegistry.ts";
import { download, figureName } from "../../../app/editionKit.ts";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { unitText } from "../../../app/units.ts";
import { useApi, useArtifactClient, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { validityOf, worstValidity } from "../../../features/results/model/viewModels.ts";
import { useStored } from "../../../features/live/application/useStored.ts";
import { StoredCharts } from "../../../features/live/ui/StoredCharts.tsx";
import { autoField, shownOf, type Shown } from "../model/autoField.ts";
import {
  fieldFlow, fieldGate, fieldIdOf, fieldPoll, originFlow, sourceFlow, submitFieldFlow, viewOf, type FieldSearch, type Nucleus,
} from "../model/fieldPage.ts";
import "./replay.css";

const CHOICES: readonly { value: Shown; label: string }[] = [
  { value: "molecule", label: "Molecule" }, { value: "density", label: "Electron density" },
  { value: "homo", label: "Highest filled orbital" }, { value: "lumo", label: "Lowest empty orbital" },
];

export default function Replay({ run, last, show }: ReplayProps & { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const client = useArtifactClient();
  const action = useAction();
  const caps = useCapabilities();
  const net = useConnectivity();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as FieldSearch;
  const [intents] = useState(() => new Map<string, string>());
  const [asked] = useState(() => new Map<Shown, string>());
  const capture = useRef<(() => Promise<Blob>) | null>(null);

  const list = useQuery(artifactsQuery(api, run.id, run.state));
  const stored = useStored(run, run.action === "scf" ? list.data : undefined);
  const atoms = (list.data?.config as { structure?: { atoms: Nucleus[] } } | undefined)?.structure?.atoms ?? null;
  // A field run offers the pictures of the SCF run it came from.
  const basis = (list.data?.config as { basis?: { name: string } } | undefined)?.basis?.name;
  const found = useFlow(useMemo(() => originFlow(run, basis), [run.id, run.state, basis]));
  const origin = found.state === "ready" ? found.value : null;
  const base = origin ?? run;
  const source = useFlow(useMemo(() => sourceFlow(base), [base.id, base.state]));
  const orbitals = source.state === "ready" ? source.value?.orbitals ?? [] : [];
  const fieldId = fieldIdOf(run, search);
  const field = useQuery({
    queryKey: keys.item("quantum", "field", fieldId ?? "none", 0),
    queryFn: ({ signal }) => runFlow((e) => perform(api, client, e, signal), fieldFlow(fieldId!)),
    refetchInterval: (q) => fieldPoll(q.state.data),
    enabled: fieldId !== null,
    gcTime: 0,
  });
  const got = field.data?.ok ? field.data.value : null;
  const data = got?.data ?? null;
  const gate = fieldGate(base, caps.data, net);
  // A watched run ends on its last live density, which stays selected until the viewer picks something else.
  const [picked, setPicked] = useState(false);
  const lastCloud = !picked && fieldId === null && last?.header.kind === "density" ? last : null;
  const choose = (shown: Shown) => {
    setPicked(true);
    // From a field run the picture is shown on the page of its SCF run.
    const to = run.action === "field" ? `/quantum/runs/${base.id}` : ".";
    const set = (id: string | undefined) => void navigate({
      to: to as never, replace: run.action !== "field", search: { ...search, field: id, iso: undefined, slice: undefined } as never,
    });
    if (shown === "molecule") return set(undefined);
    const known = asked.get(shown);
    if (known !== undefined) return set(known);
    // A picture that cannot be asked for is disabled, so there are options for this one.
    const options = autoField(shown, atoms!.map((a) => a.xyz_bohr), orbitals)!;
    void action.run(
      () => sendOnce(intents, `field:${run.id}:${shown}`, (key) =>
        runFlow(keeping(key, (e) => perform(api, client, e)), submitFieldFlow(base, options, key))),
      (id) => { asked.set(shown, id); set(id); },
    );
  };

  const computing = fieldId !== null && !data && (!got || fieldPoll({ ok: true, value: got }) !== false);
  const failedField = got && !data && fieldPoll({ ok: true, value: got }) === false;
  const current: Shown | "" = lastCloud ? "density" : fieldId === null ? "molecule" : data ? shownOf(data, orbitals) ?? "" : "";
  // A picture of a field is no better than the worse of the SCF run and the field run.
  const trust = worstValidity([
    { name: "The SCF run", validity: validityOf(run) },
    ...(got && run.action === "scf" ? [{ name: "The field run", validity: validityOf(got.attempt) }] : []),
  ]);
  const view = data ? viewOf(search, data) : null;
  const energy = orbitals.find((o) => o.index === data?.orbital)?.energy;
  // Why the other pictures cannot be asked for, if they cannot.
  const usable = !!atoms && base.action === "scf" && gate.enabled;
  const why = run.action === "field" && found.state === "ready" && origin === null
    ? "No accepted electronic structure run of this molecule and basis is here, so no other picture can be computed."
    : base.action === "scf" && !gate.enabled ? gate.reason : null;
  const caption = data
    ? (data.quantity === "density" ? "Electron density" : `Orbital ${data.orbital}`) + `, surface at ${view!.iso} ${data.units}`
    : "Molecule";

  const save = async () => {
    const picture = await capture.current?.();
    if (picture) {
      download(await captionPng(picture, [caption, "Lengths in bohr", `Validity: ${VALIDITY_WORDS[trust.validity]}`]),
        figureName(run.id, "stage", "png"));
    }
  };

  return show({
    data: data && view ? { kind: "density", atoms: data.nuclei, grid: data.grid, field: data.values, signed: data.quantity === "orbital", iso: view.iso }
      : lastCloud ? { kind: "frame", frame: lastCloud }
      : atoms ? { kind: "molecule", atoms: atoms.map((a) => ({ z: a.z, position: a.xyz_bohr })), unit: "bohr" }
      : null,
    empty: list.error ? "The molecule of this run could not be read." : "Reading the molecule…",
    captureRef: capture,
    readouts: (
      <div className="live-readouts">
        <StatTile size="sm" label="Showing" value={computing ? "Computing…" : failedField ? "No field" : lastCloud ? "Electron density" : caption.split(",")[0]!} />
        {data && <StatTile size="sm" label="Surface at" value={view!.iso} unit={unitText(data.units)} />}
        {data?.quantity === "orbital" && energy !== undefined && <StatTile size="sm" label="Orbital energy" value={energy} unit="hartree" />}
        {data && trust.validity !== "accepted" && <ValidityBadge status={trust.validity} />}
      </div>
    ),
    transport: (
      <div className="ui-transport">
        <div className="quantum-show">
          <SegmentedControl label="Show" value={current} onChange={(value) => choose(value as Shown)}
            options={CHOICES.map((c) => ({
              ...c,
              disabled: c.value === "molecule" ? run.action === "field" && origin === null
                : !usable || action.busy || autoField(c.value, atoms!.map((a) => a.xyz_bohr), orbitals) === null,
            }))} />
        </div>
        <Button variant="secondary" onPress={() => void save()}>Save picture</Button>
        {why !== null && <span className="ui-muted">{why}</span>}
      </div>
    ),
    panel: (
      <>
        <ActionError error={action.error} onReload={action.reload} />
        {failedField && <p role="status">The field run ended as {got.attempt.state}. Open the Fields details to try again.</p>}
        {data && trust.reason && <p>{trust.reason}</p>}
        {stored?.curves && <StoredCharts action="scf" table={stored.curves} />}
      </>
    ),
  });
}
