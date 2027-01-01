// Why a queued run does not start: the run that holds the slot, and the two ways to free it.
import type { WaitingFor } from "@bstudio/contracts";
import { Button, Link, Panel } from "@bstudio/ui";
import { ENGINE_DOWN, useEngineDown } from "../../../app/engine.tsx";

export function WaitingPanel({ waiting, onFullSpeed, onCancel }: {
  readonly waiting: WaitingFor | undefined;
  onFullSpeed(): void;
  onCancel(): void;
}) {
  // With the engine gone nothing holds the slot and nothing can end that run.
  const down = useEngineDown();
  return (
    <Panel title="Waiting its turn">
      {down ? <p>{ENGINE_DOWN}</p> : waiting === undefined ? <p>Waiting for a free slot. The run starts by itself.</p> : (
        <>
          <p><strong>{`Waiting for: ${waiting.projectName}${waiting.paused ? ", paused" : ""}`}</strong></p>
          <p>One run is calculated at a time. This one starts by itself when that one ends.</p>
          <p><Link href={`/${waiting.edition}/runs/${waiting.attemptId}`}>Open that run</Link></p>
          <div className="ui-row">
            <Button variant="primary" onPress={onFullSpeed}>Let it finish at full speed</Button>
            <Button variant="danger" onPress={onCancel}>Stop that run</Button>
          </div>
        </>
      )}
    </Panel>
  );
}
