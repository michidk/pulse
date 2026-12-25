<!-- pulse:begin -->
## Pulse

The games in this project run on Pulse. Drive, inspect and test them from the command line with `pulse`: one JSON
result per call with `--json`, no network and no model.

- `pulse describe --json` says what pulse can do; `pulse games list --json` finds the games here.
- Learn a game from the running build, not from memory: `pulse describe actions|controls|state|events --session S`.
  Names, bindings, entity references and fields belong to each game and can change.
- Workflows are in `skills/`: `pulse-explore` (find and start a game), `pulse-play` (act, step, wait, capture),
  `pulse-extend` (add actions, state and events), `pulse-debug` (record, replay, pick a pixel), `pulse-test`
  (scenarios), `pulse-profile` (measure).
- `pulse onboard` shows what a newer pulse would change in these skills and this block; `--apply` writes it.
<!-- pulse:end -->
