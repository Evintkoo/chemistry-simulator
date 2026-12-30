import type { RunTemplateProps } from "@bstudio/contracts";
import { Tabs } from "radix-ui";
import { Page } from "./Page.tsx";

export function RunTemplate(p: RunTemplateProps) {
  return (
    <Page heading={p.heading} actions={p.status}>
      <Tabs.Root value={p.view} onValueChange={p.onView}>
        <Tabs.List className="ui-tabs" aria-label="Views">
          {p.views.map((v) => (
            <Tabs.Trigger key={v.id} value={v.id} className="ui-tab">
              {v.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {p.views.map((v) => (
          <Tabs.Content key={v.id} value={v.id} className="ui-tab-content">
            {v.content}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </Page>
  );
}
