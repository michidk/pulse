---
name: pulse-test
description: Write and run scenario tests for a Pulse game - actions at ticks, conditions that must hold every tick, forbidden events, events in order and goals with deadlines - and turn a failure into a one-line repro. Use when a behavior of a Pulse game should be checked automatically, or a fixed fault should stay fixed.
---

# Test a Pulse game with scenarios

A scenario is a text file a person can review: what to do at which tick, and what must hold. `pulse test FILE` runs
it in a new session and gives one JSON result. It gives the same result every time, because a session is
deterministic.

## Find the ticks first

Play the part you want to test in a session, and note when things happen:

```sh
pulse session start harbor --project consumers/harbor --name probe --headless --paused --seed 17 --json
pulse step 1 --session probe --json
pulse input cargo.load --session probe --json
pulse step 1 --session probe --json
pulse events --session probe --json
pulse session stop probe --json
```

The events show the boat docked at the home pier at tick 1 and the crate loaded at tick 2.

## Write the scenario

`scenarios/harbor-delivery.pulse` is a complete one:

```text
game harbor
project ../consumers/harbor
seed 17
ticks 400
at 2 cargo.load
at 3 sail.trim {"amount": 1}
at 311 sail.trim {"amount": 0}
at 360 cargo.unload
always state.game.boat.speed <= 4.5
forbid boat.aground
order boat.docked cargo.loaded boat.docked cargo.delivered
goal state.game.docked == "east" by 350
goal state.game.delivered == 1 by 400
```

- `game`, `project` (for a game with a manifest, from the scenario's directory), `seed`, and `ticks`, how long it
  runs (the last tick named when left out).
- `at TICK ACTION [ARGS]`: the action applies at that tick. Ticks start at 1. Arguments are JSON, checked as
  `pulse input` checks them.
- `always PATH OP VALUE`: holds after every tick. `goal PATH OP VALUE by TICK`: holds at some tick by then.
  Paths read `tick`, `revision`, `digest` and `state...` as `pulse inspect state` gives it. OP is `==`, `!=`, `<`,
  `<=`, `>` or `>=`; VALUE is JSON, so text goes in double quotes.
- `forbid EVENT...`: never happens. `order EVENT...`: each happens in its turn and none before it; name an event twice
  if it happens twice.

Check one thing per line, and give a goal the tick it must be met by, with a little room: the result says the tick
each goal was met at.

## Run it

```sh
pulse test scenarios/harbor-delivery.pulse --json
pulse test scenarios/harbor-delivery.pulse --keep delivered --json
pulse inspect state --session delivered --json
pulse session stop delivered --json
```

`--keep NAME` leaves the session at the last tick, or at the failing one, so you can inspect it.

## Read a failure

A failure stops the run at its tick. `result.failure` has the `kind`, the scenario `line`, the `tick`, a `message`
and the `actual` value; `error.message` reads `FILE:LINE: KIND: MESSAGE`.

- `invariant`, `forbidden_event`, `event_order` and `deadline` (status `failed`, exit 1): the game did something the
  scenario does not allow. This is the test working.
- `setup` (exit 4 or 2): the scenario cannot run as written. An action does not exist, does not take those
  arguments, or cannot be taken at its tick (the message gives the game's reason). Fix the scenario, not the game. A
  line that does not parse is `invalid` (exit 2) with its line, and so is a scenario that checks nothing.
- `timeout` (exit 5): the run took longer than `--timeout-ms`. `crash` (status `internal`, exit 6): the game's process
  ended during the run; that is a bug in the game or the engine, not a failed check.

On a failure the recording is written to `build/scenarios/NAME.recording.json`, and `result.repro` is one command:
`pulse replay build/scenarios/NAME.recording.json --until TICK --keep repro`. It plays the run again to the failing
tick and keeps the session there. Debug from there with the `pulse-debug` skill (inspect, pick, fork), and run the
scenario again (`result.rerun`) after the fix.
