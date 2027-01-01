# What only the owner can do

Everything here needs a person, a second computer or a decision. None of it is done. An agent must not write any file under
`release/signoff/`, `release/manual/` or `release/usability/sessions/`.

Do items 1 and 2 first: they change files, and so the release commit. Items 3 to 7 all name that commit. Take it with
`git rev-parse HEAD` on a tree with no uncommitted files, and do not change the code afterwards, or repeat them.

## 1. Choose a licence

There is no `LICENSE` file, so nobody may legally reuse or redistribute the source, and the licence check of the release fails.

1. Choose one (for example Apache-2.0, MIT or a proprietary notice).
2. Put its text in `LICENSE` at the top of the repository.
3. In `README.md` replace the sentence that says none is chosen, and in `release/licenses/reference-data.yaml` replace
   `project work; the project has no licence yet` with the licence's SPDX name.

## 2. Decide about the NIST data

`fixtures/reference/materials/nist` (and its `configs` and `source` folders) have `license: ""` in
`release/licenses/reference-data.yaml`, on purpose. NIST's set is listed as SRD 173, and
<https://www.nist.gov/open/license> excludes Standard Reference Data from its no-copyright statement.

Do one of these:

- Ask NIST (data@nist.gov) whether the sample configurations and results may be redistributed with this source. When the
  answer is yes, write the terms into `license` and the reply's date into `rights_note` of those three rows.
- Or decide that the files leave the repository and are fetched by the user. That is a code change: say so.

## 3. Science gates on a real Intel or AMD laptop

Needed: an x86-64 machine with AVX2 (not emulated, not a virtual machine on a Mac), Docker, git, about 12 GiB free.

1. On this laptop: `git bundle create bstudio.bundle main`, and copy `bstudio.bundle` to the other machine.
2. On the other machine follow [amd64-handoff.md](amd64-handoff.md) (a clone and four Docker commands).
3. Copy the returned folder's content to `release/evidence/09/science/amd64/` here. It must hold `digests.json`,
   `cpuinfo.txt` and the gate rows.

## 4. VoiceOver, Safari and the second computer

Follow [manual-checks.md](manual-checks.md) against the shipped app (`docker compose up -d`, <http://localhost:8080>).

- VoiceOver steps V1 to V10, in both editions. Write `release/manual/voiceover.json`.
- Safari frame time with 10,000 atoms (id `F1`). Write `release/manual/safari.json`.
- From another computer on the network, the app must not answer (id `N1`). Write `release/manual/second-machine.json`.

Steps whose words no longer match the pages (the start page is Home, a "project" is a "simulation") are read with the
new word. Note it in `note`.

## 5. Three testers

Three people who have not seen the app, each on their own laptop, and you as the observer. Follow
[usability-protocol.md](usability-protocol.md): 45 minutes each, no help, no personal data (they are `P1`, `P2`, `P3`).

Write `release/usability/sessions/P1.json`, `P2.json` and `P3.json`, then run:

```sh
python3 tools/release_usability.py score --sessions release/usability/sessions --commit <commit>
```

All three must start the app unaided and at least two must finish a starter, name units and model, and export.

## 6. A scientific reviewer

A person who did not write the code and knows the methods. Give them the repository, both folders
`release/evidence/09/science/{arm64,amd64}` and one exported run.

1. They check models, conventions and units against `docs/user/models-and-units.md` and `docs/user/limitations.md`.
2. They replay one export following `docs/user/export-replay.md`; values agree within 1e-10 relative.
3. They write `release/signoff/science.json`:
   `{"name": "...", "date": "YYYY-MM-DD", "candidate": "<commit>", "decision": "approve", "notes": "..."}`
   (`decision` is `approve` or `reject`).

## 7. Your own sign-off

Last. Read `python3 tools/release_check.py check` output, then write `release/signoff/evint.json` with the same five
fields, under a different name from the reviewer's. `python3 tools/release_check.py check --require-signoff` must exit 0.
A tag and any push each need their own yes.
