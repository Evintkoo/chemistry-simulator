import { Button, FormField, NumericInput } from "@bstudio/ui";

export type VacancyFormProps = {
  readonly atomId: string;
  readonly error: string | null;
  readonly blocked: string | null;
  readonly busy: boolean;
  onAtomId(raw: string): void;
  onSubmit(): void;
};

export function VacancyForm(p: VacancyFormProps) {
  return (
    <section className="ui-panel ui-stack" aria-label="Vacancy study">
      <h2>Vacancy study</h2>
      <FormField id="vacancy-atom" label="Removed atom id" {...(p.error ? { error: p.error } : {})}>
        {(field) => <NumericInput {...field} rawValue={p.atomId} onChange={p.onAtomId} />}
      </FormField>
      <Button variant="primary" busy={p.busy} disabled={p.blocked !== null} {...(p.blocked === null ? {} : { disabledReason: p.blocked })}
        onPress={p.onSubmit}>
        Start vacancy study
      </Button>
    </section>
  );
}
