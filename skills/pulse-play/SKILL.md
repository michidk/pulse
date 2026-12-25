---
name: pulse-play
description: Drive a running Pulse game from the command line - queue its actions, move its clock by exact ticks, read what changed, wait for events and capture evidence. Use to operate a game's controls, reproduce behavior step by step, or check what an action does.
---

# Play a Pulse game

Read `pulse-explore` first if you do not know the game. Every command below takes `--json`; check `status` (and the
exit code) before you read `result`.

## Start paused, so that time is yours

```sh
pulse session start cube --name play --headless --paused --seed 17 --json
pulse describe actions --session play --json
```

The same game, seed and actions at the same ticks always give the same state: that is how you reproduce something.

## Act

```sh
pulse input camera.orbit --args '{"yaw":15}' --session play --json
```

An action is checked against its params and queued; `result.applies_at_tick` says when it takes effect: at the start
of the next tick, after anything queued before it (`result.seq`). Arguments can also come from a file or stdin:
`--args @move.json`, `--args -`. A refusal says why: `unavailable` (no such action, or not now: see `reason`) or
`invalid` (wrong arguments: the message names the param and its range).

## Hold controls

```sh
pulse describe controls --session play --json
pulse press Right --ticks 30 --session play --json
pulse release --all --session play --json
```

A control is a key, number key or stick the engine maps to an action: `Right` gives `camera.orbit` every tick while
it is down, `1` taps `choice.select`, `stick.x --value -0.5` turns at half strength the other way. `--ticks N` holds
it for exactly N ticks (`--ticks 1` is a tap). Controls that are down at once apply at the same tick and add up.
To hold one until you let go, keep a connection open with `pulse play`, which reads one command per line from
stdin and prints one JSON reply per line:

```sh
pulse play play < checks/hold.txt
```

where `checks/hold.txt` holds one command per line, here `press Right`, `step 30 --role developer` and
`release Right`.

Whatever `pulse play` holds is let go when it ends, even if it is killed: look for `input.released` events with
`reason: "disconnect"`.

## Send keyboard, mouse and wheel events

```sh
pulse event move --x 400 --y 300 --session play --json
pulse event button-down --session play --json
pulse event move --x 500 --y 300 --session play --json
pulse event button-up --session play --json
pulse event scroll --lines 2 --session play --json
```

`pulse event` sends what a device would, in pixels of the session's picture, and the host turns it into the same
controls and actions as a window: a left drag orbits the camera, the wheel zooms, `key-down --key Right --ticks 10`
holds a key, `text --text 2` types. `result.effects` says what each event did, or that nothing reads it; use it to
test the bindings themselves. For anything else, actions and controls say more directly what you mean.

## Move the clock

```sh
pulse step 1 --session play --json
pulse step 59 --session play --json
```

`step N` runs exactly N ticks and stays paused. Every reply carries `tick`, `revision` and `world_generation`.

## See what changed

```sh
pulse observe --session play --json
pulse observe --since g1.r60.e3 --session play --json
pulse events --since g1.r60.e3 --limit 20 --session play --json
```

`observe` gives a `cursor`; pass it back as `--since` to get the `events` and the state `changes` (`path`, `kind`
added/removed/modified, `from`, `to`) since then. It also says what you would otherwise need a screenshot for: the
`screen`, the `actions` you can take now and why the others are unavailable, the `ui` nodes you can use, the `actor`
you control and the `nearby` entities with their offset and distance, and the game's `objectives`. Use the cursor a reply gave you, not the example above. `resync: true` means the cursor is too old
(or from before a `reset`): read `pulse inspect state` again. `pulse inspect state --session play --json` gives
everything, with its `digest`.

## Wait for something

```sh
pulse wait --event cube.turned --max-ticks 600 --session play --json
pulse wait --until 'state.tick >= 200' --max-ticks 600 --session play --json
```

In a paused session this advances the clock tick by tick until the event, or until the condition on `inspect state`
holds (`PATH OP VALUE`, with `==`, `!=`, `<`, `<=`, `>`, `>=`), at most `--max-ticks`; `status: timeout` (exit 5) if
it never comes, with the last `value` it saw.

## Use the menu

`pulse inspect ui` gives the game's UI tree. `pulse ui click --id menu.resume` (or `--label Resume`) clicks the
middle of that node through the same hit test as a window, so it is refused when the node is hidden, disabled,
covered by another node (`conflict`, naming it) or when several visible nodes share the label (`conflict`, listing
their ids). `ui focus`, `ui type --text T` (into a focused text box), `ui select` and `ui navigate [--back]` do what
a person's focus, typing, selection and Tab do. The click queues the node's action for the next tick: `step 1`. A menu
opened by an action (`menu.open`) is there only after that tick runs, so step before you click in it. Event names: `pulse describe events --session play --json`.

## Evidence

```sh
pulse capture --session play --out artifacts/play.png --json
```

The real renderer draws the current frame. The reply has the same `tick` and `digest` as `inspect state` at that
moment, and `visible`: each mesh drawn, with its bounds on the picture in pixels.

## Several steps at once

```sh
pulse batch --session play --file checks/play.json --json
```

The file is a JSON list run in order, stopping at the first failure (`result.failed_at`):
`[{"op":"step","count":59}, {"op":"input","action":"camera.orbit","args":{"yaw":15}}, {"op":"step"},
{"op":"assert","path":"state.game.orbit.yaw","above":0.86}, {"op":"capture","out":"artifacts/a.png"}]`.
An assert takes `path` (into `tick`, `revision`, `digest`, `paused`, `clock...` or `state...`) and one of `equals`,
`not_equals`, `above`, `below`. A failed assert ends the batch with status `failed` (exit 1). Fields may also sit under
`args` (`{"op":"step","args":{"ticks":59}}`, `{"op":"assert","args":{"path":"clock.tick","eq":59}}`). The batch is
checked first: a malformed one is `invalid` (exit 2) and nothing in it ran.

## Retries

Give a command `--request-id ID` when you might send it twice (a timeout, a lost reply). The same id with the same
command returns the first reply and runs nothing again; the same id with another command is a `conflict`.

## Finish

```sh
pulse session stop play --json
```
