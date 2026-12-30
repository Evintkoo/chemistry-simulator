# Usability sessions

Three people, each on their own laptop, plus one observer. The sessions check that a new user can start the app and
finish a starter using the documentation alone.

## Consent and data

Explain what is recorded and get agreement before starting; the participant may stop at any time. Record no personal
data: participants are `P1`, `P2`, `P3`. No audio, video or screen recording.

## Rules

- The participant gets the repository address and nothing else.
- The observer does not help. If the participant asks, record the request; if help is then given, mark
  `help_given` for that task, or `started: false` if it was needed to start the app.
- Stop at 45 minutes.

## Tasks for the participant

1. Start the app and open it.
2. In either edition, run a starter to the end.
3. Say which units the result is in and which model produced it.
4. Export the run.

## Session file

`release/usability/sessions/P1.json` (and `P2`, `P3`), written by the observer:

```json
{"participant": "P1", "date": "YYYY-MM-DD", "commit": "<release commit>", "os": "macos",
 "started": true,
 "tasks": [{"id": "starter", "edition": "materials", "completed": true, "minutes": 12, "help_given": false}],
 "named_units": true, "named_model": true, "exported": true, "blockers": []}
```

## Pass rule

All three start the app without help, and at least two of them finish a starter without help, name units and model,
and export. `python3 tools/release_usability.py score --sessions release/usability/sessions --commit <commit>` applies
exactly this rule.

Every blocker is fixed with a test, and the affected session is repeated.
