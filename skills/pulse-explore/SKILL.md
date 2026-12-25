---
name: pulse-explore
description: Find out what a Pulse game can do from the command line (which games there are, what actions, events and state each has, what pulse cannot do) before driving it. Use first whenever you meet a Pulse project or game you do not know.
---

# Explore a Pulse game

Everything goes through the `pulse` command. In a Pulse checkout, build it once with `just build` and put it on
PATH with `export PATH="$PWD/tools/bin:$PATH"`. Outside one, use the `tools/bin/pulse` of the Pulse checkout.

Give every command `--json`: it prints one JSON result. Read `status` first (the exit code says the same), then
`result`; on failure, `error.message` says what was wrong, `error.hint` what to try, and `error.field`,
`error.expected` and `error.actual` which argument or value it was about when that is known. `pulse COMMAND --help`
explains a command and `pulse COMMAND --schema` gives its arguments as JSON.

## 1. What pulse can do

```sh
pulse describe --json
pulse games list --json
```

`describe` lists the commands, the topics you can ask about, the games, the skills, the exit codes, and what is
**unsupported**. Read that list before you assume a feature exists.

## 2. A game's actions and events, without starting it

```sh
pulse describe actions --game cube --json
pulse describe events --json
pulse describe input --schema --json
```

Each action has a namespaced `name`, `params` (kind, unit, min, max, default: a param without a default is
required), an `example` that works, and `source`: `engine` actions exist in many games, `game` actions belong to
that game alone. Never guess an action name or an argument key: take them from here. `--game` knows only the
examples built into pulse; a game of your own (one with a `pulse-game.json`) is described from a session, as below.

## 3. Look inside a running game

```sh
pulse session start cube --name explore --headless --paused --json
pulse describe actions --session explore --json
pulse describe state --session explore --json
pulse inspect state --session explore --out artifacts/explore-state.json --json
```

- A game of your own starts the same way by its name; add `--project DIR` when its `pulse-game.json` is not in the
  current directory (the skills show `--project consumers/harbor`, the game in the Pulse repository).
- A person may already be playing: `pulse session list --json` shows sessions that answer, including a game started
  with `pulse run EXAMPLE --attach NAME`. Attach with `--session NAME` instead of starting another; it keeps its state.
  A session listed with `answering: false` died; `pulse session stop NAME` removes what it left behind.
- In a session, each action also says whether it is `available` now, and the `reason` when it is not.
- `describe state` gives the coverage (which parts of the state come from the engine, which from the game, which
  are opaque) and the order the game's systems run in each tick.
- `inspect state` gives the whole state and its `digest`. Two states are the same exactly when their digests are.

## 4. Stop what you started

```sh
pulse session list --json
pulse session stop explore --json
```

## Rules

- Reading never moves time: `describe`, `session status`, `observe`, `events`, `inspect state` and `capture`.
- A `--paused` session moves only when you `step` or `wait`. Without `--paused` it runs at 60 ticks a second.
- Exit codes: 0 ok, 1 failed (a check did not hold), 2 invalid, 3 conflict, 4 unavailable, 5 timeout, 6 internal.
- Next: `pulse skills show pulse-play` to drive the game.
