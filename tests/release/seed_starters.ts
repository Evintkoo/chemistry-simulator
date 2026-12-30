// Run by tools/release_clean_clone.py in a Node container: the example runs of both editions,
// then one JSON line of starter name to final state.
import { seedExamples } from "../integration/helpers/examples.ts";

const examples = await seedExamples();
const starters = { md: examples.materials.md, h2: examples.quantum.h2 };
const states: Record<string, string> = {};
for (const [name, id] of Object.entries(starters)) {
  const response = await fetch(`${process.env.BSTUDIO_BASE_URL}/api/v1/attempts/${id}`);
  states[name] = ((await response.json()) as { state: string }).state;
}
console.log(JSON.stringify(states));
