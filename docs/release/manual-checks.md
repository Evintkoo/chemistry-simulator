# Manual checks: VoiceOver and Safari

Done by a person on the reference laptop (M4) against the shipped stack, for the release commit. An agent must not do
them or fill in the result files.

## VoiceOver (both editions)

Turn VoiceOver on (Cmd+F5) in Safari. For each step record `pass` or `fail` and what was heard.

| id | Step | Expected |
|---|---|---|
| V1 | Open the rotor on headings on the start page, a project page and a run page | one level 1 heading naming the page; no skipped level |
| V2 | Open the rotor on landmarks | banner, navigation and main are listed once each |
| V3 | Follow a navigation link | focus moves to the main content and the new title is announced |
| V4 | Read the results table of a run with VO+arrows | column headers with units are read with each cell |
| V5 | Read a chart's table alternative | the same values as the chart, with units |
| V6 | Open the delete confirmation of a project, then press Escape | focus enters the dialog, stays inside it, and returns to the button |
| V7 | Watch a running run | state changes are announced; metrics do not flood the speech |
| V8 | Zoom the browser to 200% | no horizontal page scroll, no cut-off control |
| V9 | Turn on "Reduce motion" in macOS and repeat V7 | nothing animates without your action |
| V10 | Import a structure with a broken file | the error is announced and names what to change |

## Safari frame rate

Open the 10,000-atom structure in the materials edition, drag to orbit for 10 seconds with Web Inspector's frame
timeline recording. Record the median frame time in milliseconds. Pass: median 33.3 ms or less.

## Result files

`release/manual/voiceover.json` and `release/manual/safari.json`:

```json
{"commit": "<release commit>", "tester": "<name>", "date": "YYYY-MM-DD",
 "steps": [{"id": "V1", "result": "pass", "note": ""}]}
```

For Safari use the id `F1` and put the measured median in `note`.

## Second machine

From another computer on the same network open `http://<laptop address>:8080`. It must fail to connect. Record it in
`release/manual/second-machine.json` with the same shape (id `N1`).
