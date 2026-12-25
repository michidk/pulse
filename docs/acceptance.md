# Acceptance

The final acceptance of CLI control, on 2026-12-24. Scripted tests and an agent trial are reported apart. The engine,
the CLI and the generic skills were frozen at `7372b99` before harbor gained the vocabulary these checks use (a
voyage timer, a lantern, a locked gate and a hidden inspection target) in `8de43b5`, which changes only harbor and
the tests. After the agent trial, `pulse-explore` gained two sentences that the trial showed were missing (below).

## The two games

1. **The examples built into pulse**: the cube (camera controls), the crates (rigid bodies and entities) and the
   particles (pointer, typed number keys, a toolbar). None of them has an inventory; no fixture was added for one.
2. **Harbor**, a game in a project of its own: `tests/external.test.js` copies it to `build/external/harbor`, with
   its own workspace and the engine's packages vendored under `third_party/pulse`, builds it there, and drives it with
   the installed `pulse` from `just dist` alone. It has continuous steering, a sail-trim action, a menu, a cargo
   objective, a voyage timer, a lantern, a locked gate and a hidden target.

## Scripted tests

Deterministic and model-free: `just test-session`, with `just test` for the unit tests. All passed on this run.

| Requirement | Game | Where | Result |
|---|---|---|---|
| Discover the game, start it, operate a menu, complete the task, inspect the result, save a replay | harbor | `external.test.js`, `harbor.test.js` | found by `games list`, played, recorded and replayed matched; the delivery scenario passes with its goals met at ticks 342 and 360; the menu holds the boat while open |
| A developer exports every logical field, a custom timer too | harbor | `external.test.js` | `game.voyage` is 31 after 31 ticks with a crate aboard; `game.inspection` is there |
| A player cannot read a hidden target | harbor | `external.test.js` | no `game.inspection` in the state, `hidden` names it, another digest, an assert on it fails, `record` is refused |
| A player cannot bypass a locked gate | harbor | `external.test.js` | `gate.open` is refused until a crate is delivered, for a player and a developer; `edit` is refused for a player |
| An equip action has the same restrictions as human input | harbor, cube | `external.test.js`, `controls.test.js` | `boat.equip` is refused with the same reason through `input` and `batch`, and taken once docked; `pulse event key-down` and `pulse press` give equal digests, and a window feeds its input through the same translation (`pulse.Devices`) |
| Duplicate requests | cube | `session.test.js` | a step and an action retried with their request id run once; another command under the same id is a conflict |
| A stale entity | harbor | `harbor.test.js` | a reference from before a reset, or to a crate that moved, is refused as a conflict |
| A conflicting edit; a stale patch never overwrites newer work | harbor | `edits.test.js`, `external.test.js`, `skills.test.js` | an edit on an old revision is refused; `onboard` and `skills export` keep a file someone edited (exit 3) |
| Expired cursors | cube | `session.test.js` | an old cursor, or one from before a reset, answers `resync: true` |
| Failed batches | cube | `session.test.js` | a batch stops at its failed assert (exit 1) and says which operation |
| Abrupt disconnects | cube | `controls.test.js` | controls held by a `pulse play` killed with SIGKILL are let go; 10 more ticks leave the camera where it was |
| A defect in one field for one tick, the final state matching | harbor | `external.test.js` | the build that opens the gate during tick 100 only passes the scenario; the replay of a winning run finds tick 100 and `game.gate_open` |
| A visual-only defect, the digest unchanged | harbor | `external.test.js` | a shader without its ambient term replays matched with the same digest and draws another PNG; the right shader draws the same bytes again |
| Replay a winning sequence from a clean start | harbor | `external.test.js` | the recorded run replays matched in a new session |
| Forbidden events fail a run that wins | harbor | `external.test.js`, `scenario.test.js` | the winning scenario with `forbid boat.docked` fails as `forbidden_event` |
| Removing a necessary action fails the success check | harbor | `external.test.js` | without its `cargo.unload` the scenario fails as `deadline` |
| A debugger change cannot certify a failure as a win | harbor | `external.test.js` | after a developer moves the boat with an edit, `pulse test` in that session starts the world again and still fails |
| Instrumentation off and on | particles | `pulse bench particles --profiling` | timed over untimed: update p50 x1.001 to x1.041, frame p50 x0.986 to x1.019, inside the noise of one run |

### What it cost

Measured by `tests/external.test.js` (written to `build/acceptance/harbor-metrics.json`), on llvmpipe in the dev
container of an 8-vCPU VM shared with other work. Tokens are not counted: no model takes part.

| Measure | Value |
|---|---|
| `pulse` calls in the harbor acceptance | 62, of which 12 failed, every one a refusal the test expects |
| Response bytes | 64,798 |
| Cold build of the external game (engine packages included) | 32 s |
| Cold start of a session | 164 ms |
| Warm edit to verification: patch the game, rebuild, replay to the defect | 5.3 to 8.8 s over two runs |
| A targeted read (`query --has cargo --fields cargo.place`) against the full state (`inspect state`) | 611 against 5,984 bytes |

## Agent trial

One trial, run once. It is not a scripted test, and it proves only that this agent did this once.

- **Setup.** A clean copy of the external harbor project (no recordings, no scenarios, an AGENTS.md of one line),
  onboarded with `pulse onboard --apply`, and the installed `pulse` behind a wrapper that logged every call. The
  agent was a fresh Claude Sonnet subagent with a shell. It was told to work only in the project and use only that
  `pulse`, and was given the objective in plain language: find the game, start it, deliver one crate to the far pier,
  show the state that proves it, save a recording of the winning run, check that it replays, and stop its sessions.
  It was given no action names, entity references or controls. Nothing enforced the boundary: it had the same shell
  as everything else, so this is not an isolated evaluator.
- **Result.** It completed every part. It found harbor through `AGENTS.md`, the skills and `describe`, delivered a
  crate at tick 374 with five actions, showed `delivered: 1` and `docked: "east"`, recorded `artifacts/win.json`, got
  `matched: true` from its replay, and stopped its sessions. Replaying that recording here again matched over 374 ticks
  and ended with one crate delivered at the east pier.
- **Cost.** 70 `pulse` calls, 2 of them refused, 167,980 response bytes (from the wrapper's log); 17 tool calls and
  75 s; the harness reported 73,672 tokens for the subagent.
- **Failures it hit, and how it recovered.** `describe actions --game harbor` is refused for a game with a manifest;
  it read the message and used a session. `cargo.unload` was refused at x = 9.4 m, short of the pier; it read the
  reason, trimmed the sail a little and docked. It read the game's source, which is in the project, to learn that the
  boat docks on the first tick.
- **What it found unclear, and what changed.** `pulse-explore` did not say that `--game` knows only the built-in
  examples, nor that `--project` is needed only outside the game's directory: both sentences are now in it. It also
  reported a refusal printed as "cannot bepulse: ...", which was not reproduced here; the JSON on stdout and the
  message on stderr were probably interleaved in its terminal. The game does not say how slow and how close the boat
  must be to dock: that is the game's, not the CLI's, to tell.

## Not verified, or blocked

- Only llvmpipe: no hardware GPU or real display has run any of this.
- The first game is the examples, which have no inventory; the inventory-shaped checks (equip, a hidden target, a
  gate) ran on harbor.
- One agent trial, with no isolated evaluator. An agent with the same shell could read or change anything.
- Hidden paths cover the state a game reports; a game must keep hidden values out of its entities, its UI and its
  events itself (`pulse.App.hidden` says so).
