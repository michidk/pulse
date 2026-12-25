---
name: pulse-extend
description: Add actions, events, entities or a menu to a Pulse game, or make a new game that the pulse command can start, then prove each addition from the command line. Use when a game needs a control an agent or player can use, or when a game outside the engine should be driven through pulse sessions.
---

# Extend a Pulse game

A game tells Pulse what it can do through `pulse.App`. The `pulse` command, the session host and the skills read it
from there, so a new action needs no change to the CLI, the skills or the tests. `consumers/harbor` is a complete
example outside the engine: read `consumers/harbor/game/harbor.blood` beside this.

## Add an action

In the game's `impl pulse.App`:

- `actions()`: the engine actions it reads (`pulse.input_actions_named(["camera.orbit"])`), then one
  `pulse.ActionSpec` per action of its own. Give it a namespaced name (`sail.trim`), a purpose, typed `params` with
  `help`, `unit`, `min`, `max` and a `default` when one makes sense, the `effects`, and an `example` that works.
- `unavailable(game, name)`: `.Some(reason)` when the action exists but cannot be taken now. The reason is shown to
  whoever tried, so write it for them: "the boat is not docked at the east pier".
- `update(mut game, system, step)`: read `step.actions` in one system. The host has already checked every argument
  against the spec, defaults filled in: use `a.number("amount")`, `a.integer`, `a.flag`, `a.text`.

## Tell what happens, and what there is

- Events: keep a `pulse.Events<T>` in the game's state, `send` to it from a system, give `drain_named("my.event")`
  back from `take_events`, and name them all in `event_names`.
- Parallel work: a system whose work splits into independent parts implements `split` and `join`; the engine runs
  the parts at once.
- State: `state(game)` returns JSON; `pulse.reflect(value)` makes it from any value whose type derives `std.Json`.
  Whatever it leaves out, `pulse inspect state` marks as not covered.
- Entities: `entities(game)` gives `pulse.EntityRow`s (index, generation, name, components). When a place in a table
  is reused, raise its generation: older references then answer `conflict` instead of naming the wrong thing. A game
  with a `pulse.World` can return `world.rows()`, and add its own `pulse.Components<T>` with `add_to_rows`.
- Draws: set `entity` on each `pulse.Draw` of an entity to its index, so `pulse capture` and `pulse pick` name it.
- Schedule: `access()` names what each system reads and writes.
- Menus: `ui(game)` returns a tree of nodes (`id`, `role`, `label`, `enabled`, `visible`, `bounds`, `action`,
  `args`, `children`). Give every node that acts a stable `id` and `bounds` (`[x, y, width, height]`, fractions of the
  picture from the top left) where it is drawn, so `pulse ui click` and a window's click reach it through the hit
  test; a `textbox` gets typed text as its action's `text`. Check with `pulse ui click --id ID` and `pulse observe`.
- Several local players: `players()` says how many; each action's `player` (from 1, 0 for none) says who sent it.
  `denied(game, action)` gives why that player may not take it (another's walker or item), and `hidden_for(player)`
  what that player may not read (another's inventory). See `examples/inventory`; check with `--role player --player 2`.
- Objectives and the player: `objectives(game)` gives `pulse.Objective`s (label, done, progress) and `actor(game)` the
  index of the entity a player controls; `pulse observe` then lists them and the entities nearest that one.

## Offer edits

Edits change the game directly, for a developer who wants it in a given place. `edits()` lists them as
`pulse.ActionSpec`s, as `actions()` does, and `edit(mut game, name, args)` makes one: return `.None` when it is made,
or `.Some(reason)` when it cannot be (see `boat.place` in harbor). The host checks the arguments first, makes a list
of edits on a copy that it drops if one fails, keeps the game as it was for `undo`, and records the edit so a replay
makes it again.

## A game outside the engine

Three files beside the gameplay package, as in `consumers/harbor`:

- a host package whose `main` provides the GPU and physics services and calls
  `pulse.host.game_main<YourGame>("yourgame", args, DEVELOPMENT)` (copy `consumers/harbor/host/main.blood`). It
  serves sessions and answers `pulse capture`, `pulse run` and `pulse describe actions --game` for the game. Pass
  false in a distribution build: that build never grants the developer role. For `pulse verify yourgame`, answer
  `verify` first, as `examples/cube/host/main.blood` does.
- a `pulse-game.json`: `schema_version`, `name`, `purpose`, `command` (the binary, relative to the manifest), `root`
  (the directory it runs in, `.` by default), `actions` and `events`.
- the binary itself: `tools/bl blood build harbor.host.main -o consumers/harbor/build/harbor --release`.

Pulse takes bgpu from a submodule, not as a fetched dependency, so the game's packages are members of Pulse's workspace
(`workspace.blood`); the `pulse` command still knows the game only from its manifest.

## Prove it from the command line

```sh
pulse games list --project consumers/harbor --json
pulse session start harbor --project consumers/harbor --name extend --headless --paused --json
pulse describe actions --session extend --json
pulse input sail.trim --args '{"amount":0.5}' --session extend --json
pulse step 30 --session extend --json
pulse inspect state --session extend --json
pulse query --has cargo --fields cargo.place --session extend --json
pulse describe state --session extend --json
pulse session stop extend --json
```

Check that the new action is listed with `source: "game"`, that a value out of range is refused as `invalid`
(exit 2), that the reason from `unavailable` comes back as `unavailable` (exit 4), that the state changed the way
the action promises, and that `coverage` says what the game still keeps to itself. Then add the same steps to a
test (see `tests/harbor.test.js`), and a unit test of the system beside the game.
