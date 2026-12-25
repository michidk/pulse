# Driving games from the command line

`pulse` can start a game in a named **session**, drive it with the game's own **actions**, move its clock by exact
ticks, read its **state** and capture what it draws: all from separate command-line calls, with one JSON result each.
It is made for coding agents and test scripts. It needs no network, no model credentials and no service: a session
is a background process of this user, reached through a Unix socket in a private directory.

The skills in [`skills/`](../skills) teach an agent the workflow (`pulse skills list`). This page is the reference.

## The walkthrough

```sh
export PATH="$PWD/tools/bin:$PATH"     # the pulse command; `just build` first
pulse session start cube --name orbit --headless --paused --seed 17 --json
pulse describe actions --session orbit --json
pulse step 59 --session orbit --json
pulse input camera.orbit --args '{"yaw":15}' --session orbit --json
pulse observe --session orbit --json          # tick 59, camera.orbit queued
pulse step 1 --session orbit --json
pulse capture --session orbit --out artifacts/cube-60.png --json
pulse inspect state --session orbit --json    # tick 60, the same digest as the capture
pulse session stop orbit --json
```

`tests/session.test.js` runs exactly this, then runs it again in a second session and checks that the digest is the
same (a replay), and against a third session without the action to check that the camera really turned by 15
degrees. `just test-session` runs it.

`tools/bin/pulse` runs `build/pulse` directly where it can. Where it cannot (no Vulkan driver on the host, as in the
dev container setup), it runs it in a long-lived container, `pulse-dev-<uid>`, so that a session outlives the call
that started it; `tools/bin/pulse --stop-container` removes that container and its sessions.

## The model

- **One running game per session, one clock.** A session host runs the game's normal systems at 60 ticks a second,
  or not at all when paused. `step N` runs exactly N ticks and stays paused. Reading (`describe`, `session status`,
  `observe`, `events`, `inspect state`, `capture`) never moves time.
  A host that died leaves its socket: `session list` shows it with `answering: false`, and `session stop` removes it
  (`stopped: false`, `removed`).
- **Actions.** Each game lists the actions it accepts in `pulse.App.actions`: a namespaced name, typed params with
  units, ranges and defaults, what it changes, and a working example. `pulse input NAME --args JSON` checks the
  arguments against that spec in the host and queues the action. Queued actions apply at the start of the next tick
  in the order they were queued. The engine's own actions (`camera.orbit`, `camera.zoom`, `light.turn`,
  `choice.select`, `pointer.move`, `pointer.click`, `player.walk`, `player.jump`) become the tick's `pulse.Input`; a game's own actions reach its systems as `step.actions`. An
  action can exist but be unavailable now (`pulse.App.unavailable`), with a reason.
- **Controls.** Keys, number keys and sticks map to the engine's actions (`pulse describe controls`). A window run
  and a session hold them the same way, so a person and a script give the same actions: a held control gives its
  action every tick, a tapped one acts on one tick, a stick scales by `--value`. `pulse press CONTROL --ticks N`
  holds one for exactly N ticks. Holding until `release` needs a connection that stays open, `pulse play`, and the
  host lets go of everything a connection held when it ends, however it ends (`input.released`, reason `disconnect`).
  Release also happens when the ticks run out (`expired`), on `reset` and on `session stop`. In each tick, held
  controls apply first in the order they were pressed, then queued actions by `seq`.
- **Device events.** `pulse event KIND` sends what a keyboard, mouse or wheel would: `key-down --key Right --ticks 10`,
  `key-up`, `move --x --y` (pixels of the session's picture), `button-down`/`button-up --button left|right|middle`,
  `scroll --lines`, `text --text 2`. The host turns it into controls and actions exactly as a window does, and the
  reply lists what each event did, or that nothing reads it. A left drag gives `camera.orbit` (half a turn across the
  picture; the other way round in a game whose `App.mouse_look` is on, such as blocks, so the view follows the
  pointer), a press and release in one place gives `pointer.click` (button 1 left, 2 right), the wheel gives
  `camera.zoom` and a move gives `pointer.move`. `W`, `A`, `S` and `D` hold `player.walk` and `Space` holds
  `player.jump`; in a window, Space pauses instead for a game that does not read `player.jump`, and `P` always
  pauses. A window also reads the first Linux gamepad
  (`/dev/input/js0`..`js3`): its first stick is `stick.x`/`stick.y` and its buttons 1 to 9 are the number keys.
- **Headless and simulation-only.** A `--headless` session (the default) opens no window and draws off screen only
  when asked to (`capture`, `pick`, `profile`). `--simulation-only` never draws: it opens no GPU, so it runs where
  there is none, with the same systems and the same digests, and refuses `capture`, `pick` and `profile`
  (`unavailable`).
- **Visible sessions.** `session start --visible` opens a window that shows the game as the session runs it, at most
  60 frames a second (`session status` counts `frames_shown`), and feeds the window's keys, mouse, wheel and gamepad
  into the session like `pulse event`. The session still owns the clock: Space, N and R do not pause, step or reset
  it. Closing the window stops the session (`session.stopped`, "the window was closed"). It needs a display.
  `pulse run cube --attach dev` is the same thing started as a developer starts a game: it stays in the foreground
  until the window is closed (or the session is stopped), and meanwhile `pulse ... --session dev` attaches to the game
  as it is being played, without restarting or resetting it. A plain `pulse run` opens no session; a game outside the
  engine is started with `session start --visible`.
- **State.** `inspect state` gives the clock, the seed, what the frame shows (camera, light, every draw, and the
  entity a draw draws), where the physics engine has each body, what the game reports through `pulse.App.state`,
  and its entities under `entities.e<index>`. The `coverage` part says where
  each part comes from; a game that reports nothing is marked opaque, not hidden. The `digest` is the SHA-256 of the
  canonical JSON (keys sorted): equal digests mean equal states.
- **Entities.** A game that reports entities (`pulse.App.entities`; a `pulse.World` gives `world.rows()`) can be
  searched: `pulse query --has mesh,transform --name crate --fields transform.position --limit 20` gives a page,
  with `next` to pass as `--after` for the one after it, and `total`. `--tag cargo` keeps entities whose `tags`
  component (a list of strings) holds it, `--related aboard:g1.e0.v1` those whose `aboard` component names that
  entity (`{"entity": 0}`, as `parent` does in a `pulse.World`), and `--near X,Y,Z --within R` those whose
  `transform.position` is that close. A page gives the `revision` it read; pass it as `--revision` with `--after`, and
  a page of a session that moved since is a `conflict` instead of a page that skips or repeats an entity. `pulse describe components` lists the
  component names, how many entities have each, and their fields. Every entity has a reference
  `g<world generation>.e<index>.v<generation>`. `pulse inspect entity REF` refuses a stale one as a `conflict`:
  from before a `reset`, or to a place that another entity took (its generation went up).
- **Schedule and UI.** `describe state` lists the systems in the order they run each tick, with what each reads and
  writes when the game declares it (`pulse.App.access`) and its `last_run`: the tick it last ran, or that it is
  skipped because the session is paused. `pulse track state.game.boat.x,state.game.delivered` (developer) traces
  fields of the game's state to the system and tick that last changed them; `pulse track` reads them and
  `--clear` stops. While a field is traced, the state is read after every system, so each tick costs more. `pulse inspect ui` gives a game's menu as a tree
  (`pulse.App.ui`): each node's stable `id`, `role`, `label`, `enabled`, `visible`, `focused`, `bounds` (`[x, y,
  width, height]` as fractions of the picture from the top left) and the action and arguments that choosing it sends.
  Harbor has a menu; of the examples, the particles have a toolbar that picks the size of the cloud. Pulse draws no 2D
  UI yet, so the bounds are the game's layout and a capture does not show the menu.
- **Using the UI.** `pulse ui click --id ID` (or `--label TEXT`, or `--x --y` in pixels) moves the pointer to the
  middle of the node and clicks there. The click goes through the same hit test as a window's
  (`pulse.Devices.feed_ui`): the topmost visible node under the pointer gets the focus and, when it is enabled, its
  action is queued; later nodes cover earlier ones, children cover their parent, and a hidden node hides what it
  holds. A node that is hidden or disabled is `unavailable` (with the action's reason), one covered by another node is
  a `conflict` naming it, and a label that several visible nodes share is a `conflict` listing their ids.
  `ui select` clicks a node with a `selected` state, `ui focus` only moves the focus, `ui type --text T` sends text
  to the focused text box (`role: textbox`) as its action with `text` added, and `ui navigate [--back]` moves the
  focus as Tab does. In a window, Tab moves the focus and Enter chooses the focused node while one has it.
- **Cursors.** `observe`, `events` and `session status` give a cursor, `g<world generation>.r<revision>.e<event>`.
  `observe --since CURSOR` gives the events and the state changes (`path`, `kind` added, removed or modified,
  `from`, `to`) since then. A session keeps
  the last 32 observed states and 4096 events; an older cursor, or one from before a `reset`, answers `resync: true`.
- **Events.** The engine logs `session.*`, `input.queued`, `input.applied`, `input.pressed` and `input.released`; a game adds its own through
  `pulse.App.take_events` and names them in `pulse.App.event_names`. `wait --event NAME` in a paused session is an
  explicit, bounded advance: it steps until the event, at most `--max-ticks`. `wait --until 'state.game.delivered >= 1'`
  steps until a condition on `inspect state` holds (the paths and comparisons of a scenario), and on a timeout gives
  the last value it saw.
- **Observing without a picture.** Besides the changes, `observe` gives the `screen` (the open menu's label, or
  `play`), the `actions` available now and those that are not with their reasons, the `ui` nodes that can be used
  now (with `bounds`, `focused` and `covered_by`: false, the id of the node over it, or null when the node gives no
  bounds), the `actor` a player controls and the `nearby` entities nearest it with their offset and distance
  (`pulse.App.actor`), and the game's `objectives` (`pulse.App.objectives`: label, done, progress).
- **Roles.** The host binds each request to a role with a token from its private session file: observer (reads),
  player (also acts and waits in a running game), developer (also owns the clock, resets and stops). `--role` asks
  for one. A game's distribution build does not grant developer (`pulse.host.Options.privileged`). Paths a game lists
  in `pulse.App.hidden` (such as `game.target`) only a developer reads: an observer or a player gets `inspect state`,
  `observe` changes, batch asserts and digests without them, and `inspect state` names them under `hidden`. A
  recording holds every field, so `record` needs the developer role.
- **Players.** A game with several local players (`pulse.App.players`) gets a player token for each: `--role player
  --player 2` binds the second. Each action then carries its sender (`pulse.Action.player`), the host asks the game
  whether that player may take it (`pulse.App.denied`, such as a thing another player owns), and the state, changes
  and digests a player reads leave out what the game hides from that player (`pulse.App.hidden_for`, by default
  `pulse.App.hidden`). Recordings keep who sent each action. The `inventory` example has two walkers, one for each
  player, each carrying things only its player sees; the arrow keys walk the first one.
- **Retries.** A request with `--request-id` is answered once: the same id with the same command returns the first
  reply without running it again, so a step or an action whose reply was lost can be sent again safely. The same id
  with another command is a conflict.
- **Batches.** `pulse batch --file F` runs a JSON list of `step`, `input`, `observe`, `capture` and `assert`
  operations (or any other session command) in one request, in order, and stops at the first that fails, giving
  `completed`, `failed_at` and the tick it stopped at. The whole list is checked before any of it runs: an
  operation that is not an object, names no command, or has arguments that do not fit is `invalid` and nothing ran.
  An operation is flat, `{"op": "step", "count": 59}`, or keeps its fields under `args`, `{"op": "step", "args":
  {"ticks": 59}}`, where `ticks` is a step's count, `params` an input's arguments and `eq`, `ne`, `gt`, `lt` an
  assert's `equals`, `not_equals`, `above`, `below`. An assert's paths include `clock.tick` and `clock.paused`. A
  batch is not a transaction: what ran before a failure stays done (edits are the atomic kind).

## Recordings, replay, restore and forks

A session is deterministic: the same game, seed, size and actions at the same ticks give the same states, and so the
same digests. `pulse record --session S --out FILE` writes what a session did since tick 0: the seed, every action at
the tick it applied (held controls included), the tick rate (60), the scene file the game loaded and its SHA-256, the
state at tick 0, the digest at the end, and, for a session started with `session start --record`, the digest and the
changes of every tick (up to 3600 ticks). Pulse has no random number service: a game makes its numbers from the seed
it is given (`pulse.App.seeded`), and a generator it keeps is part of its state, so the digests cover it. Without `--record`, a
session serializes nothing while it runs, and a replay can compare only the start and the end.

```sh
pulse session start crates --name bug --headless --paused --seed 17 --record --json
pulse step 120 --session bug --json
pulse record --session bug --out artifacts/bug.json --json
pulse replay artifacts/bug.json --json                    # in a new session; matched: true, every tick compared
pulse replay artifacts/bug.json --keep again --json       # after a change: where it first differs, and stays there
pulse restore 60 --session bug --json                     # back to tick 60; what came after it is dropped
pulse session fork bug --name bug-b --tick 60 --json      # a second session at tick 60; bug is not changed
```

`replay` stops at the first tick whose digest differs and lists the places, at most 20: the `path` in the state, the
`entity` it belongs to (`entities.e3...`, or a draw of that entity) with its name, the `field` inside the entity, and
the `expected` and `actual` values, with a `repro` command that plays it again up to that tick. The session stays at
that tick, so it can be inspected and captured there. With `--session`, a replay starts that session's world again
instead of a new one; the session must run the same game with the same seed and size (`conflict` otherwise).

A recording is refused when it cannot be played the same way: another format version (`invalid`; there is no older
format to migrate from yet), an action the game no longer has or whose version changed (`unavailable`, `conflict`), or
arguments that no longer fit (`invalid`). `restore` is a replay of the session's own recording; if it fails, the game
does not play the same way twice, and the difference says where.

## Pictures and pixels

`pulse capture --session S --out FILE` draws the session's frame with the real renderer and writes it as a PNG. Its
`visible` list gives each draw that can be seen: its mesh, shader, projected bounds as [left, top, right, bottom]
pixels, and the entity it shows (`entity`, `entity_name`) when the game sets `pulse.Draw.entity`. `pulse pick X Y
--session S` says what makes one pixel: the frame is drawn again without each draw whose bounds cover the pixel, and
every draw whose absence changes it is a hit, with its entity, mesh, shader, texture, base color and blend. The opaque
draw in front comes first; draws that blend over it follow. A pixel no draw makes is `background`. A picture that is
wrong while the state is right is found this way: pick the wrong pixel, then inspect the entity it names.

## Profiling

`pulse profile --ticks N --warmup W --session S --out FILE.csv` runs the session's next W + N ticks with every system
timed and draws each tick off screen with the real renderer; it needs the developer role and leaves the session paused.
The reply gives p50, p95 and mean in milliseconds of `cpu.tick` (the whole tick, with the host's input and events),
`cpu.physics`, each of `cpu.systems` (with its heap allocations per tick, from `std.perf.heap_allocs`), the render parts
`extract`, `upload`, `submit` (CPU time to hand the pass over) and `wait` (the CPU waiting for the GPU), `render.gpu`
(the pass by the GPU's own timestamps, `null` without timestamp queries), `draws`, `instances` and `frame` (tick to
tick). `software: true` labels a CPU adapter, where `wait` and `gpu` are CPU time. The CSV has one row per measured
tick. Timing is on only while `profile` runs: otherwise `pulse.Sim.step` tests one flag per tick. `pulse bench particles
--profiling`, run from the root of the checkout, runs each cloud untimed and timed and reports the ratio as `overhead`.
The `pulse-profile` skill is the workflow.

## Edits

A game can offer edits: changes made to it directly, not by playing (`pulse.App.edits` lists them like actions, and
`pulse.App.edit` makes one or says why it cannot). `pulse describe edits --session S` lists them. Edits are a
developer's tool: they need the developer role, which a distribution build never grants.

```sh
pulse describe edits --session dock --json
pulse edit boat.place --args '{"x":4,"z":2}' --preview --session dock --json    # the changes, nothing kept
pulse edit boat.place --args '{"x":4,"z":2}' --expect-revision 0 --session dock --json
pulse edit --file artifacts/moves.json --session dock --json  # a list of {name, args}: all of them or none
pulse undo --session dock --json
```

A preview returns the changes in the state, the digest before and after, and the command that commits it. Each commit
raises the session's `revision`; with `--expect-revision`, an edit made on a revision that has moved on is refused as
`conflict`. A list of edits is made all together or not at all: if one cannot be made, the session is not changed and
the reason names it (`unavailable`). `undo` takes back the last commit; it is refused when nothing is left to undo
(`unavailable`) or when the session has stepped or changed since (`conflict`). A recording keeps every edit and undo
at its tick, so a replay, a restore and a fork make them again; a recording with an edit the game no longer has is
refused (`unavailable`).

## Scenario tests

A scenario is a text file that says what to do at which tick and what must hold, one line each (`#` starts a comment).
`pulse test FILE` starts a session of its game with `--record`, runs it tick by tick to its end or its first failure,
and stops the session unless `--keep NAME` keeps it at that tick. With `--session S`, it starts that session's world
again instead (the same game and seed, `conflict` otherwise).

```text
# The boat loads a crate at the home pier, sails east, docks and delivers it, and never runs aground.
game harbor
project ../consumers/harbor                  # a game with a manifest, from the scenario's directory
seed 17
ticks 400                                    # how long it runs; the last tick named below when left out
at 2 cargo.load                              # an action applied at that tick, with its arguments as JSON
at 3 sail.trim {"amount": 1}
always state.game.boat.speed <= 4.5          # holds after every tick
forbid boat.aground                          # never happens
order boat.docked cargo.loaded boat.docked cargo.delivered   # each happens in its turn, none before it
goal state.game.docked == "east" by 350      # holds at some tick no later than this
```

Paths are those of a batch's `assert`: `tick`, `revision`, `digest` and `state...` as `pulse inspect state` gives it.
Comparisons are `==`, `!=`, `<`, `<=`, `>` and `>=`; numbers compare as numbers, and other values as JSON. The result
gives the tick each goal was met at, or the `failure`: its `kind`, the `line` of the scenario, the `tick`, a message
and the `actual` value. The kinds tell a game that fails from a test that cannot run:

| Kind | Status | Exit | Meaning |
|---|---|---|---|
| `invariant` | `failed` | 1 | An `always` line did not hold after a tick. |
| `forbidden_event` | `failed` | 1 | An event a `forbid` line names happened. |
| `event_order` | `failed` | 1 | An event of an `order` line happened before its turn, or one did not happen by the end. |
| `deadline` | `failed` | 1 | A `goal` did not hold by its tick. |
| `setup` | `invalid`, `unavailable` | 2, 4 | An action of an `at` line does not exist, does not take its arguments, or cannot be taken at its tick. |
| `timeout` | `timeout` | 5 | The run took longer than `--timeout-ms` (10 minutes by default). |
| `crash` | `internal` | 6 | The game's process ended during the run. |

A scenario that does not parse is `invalid` (exit 2) with its file and line, and so is one with no `goal`, `always`,
`forbid` or `order` line, which would pass whatever the game did. On a failure, the recording goes to
`build/scenarios/NAME.recording.json` (or `--out`), and `repro` is the one command that plays it again up to the
failing tick and keeps that session to inspect: `pulse replay build/scenarios/NAME.recording.json --until T --keep
repro`. `rerun` runs the scenario itself again; it gives the same result every time.

## Results and exit codes

Every result is one JSON object: `schema_version`, `request_id`, `status`, `command`, `role`, `session`, `game`,
`world_generation`, `tick`, `revision`, `build`, `evidence` (files written), `result` and `error`: the `message`, a
`hint` with the command that recovers, and when known the `field` it is about (an argument such as `limit`, an
action's `args.yaw`, a batch's `[0].count`, or a state path), what was `expected` (`<= 1000`, `one of: a, b`) and
the `actual` value. The `status` is the stable error code.

| Status | Exit | Meaning |
|---|---|---|
| `ok` | 0 | Done. |
| `failed` | 1 | A check or an assertion did not hold. |
| `invalid` | 2 | The request is wrong: an unknown option, an argument out of range, a bad cursor. |
| `conflict` | 3 | The session is not in the state the request expects: the name is taken, a request id was reused. |
| `unavailable` | 4 | No such session, game or action, the action cannot be taken now, or the role does not allow it. |
| `timeout` | 5 | A wait ended without its event or condition, or a test ran out of time. |
| `internal` | 6 | A bug in pulse. |

## One registry

Every command is an entry of the table in [`pkg/host/registry.blood`](../pkg/host/registry.blood): its name,
version, purpose, arguments (kind, default, range, unit, choices), result, errors, role, side effects and an example.
`pulse --help`, `pulse COMMAND --help`, `pulse COMMAND --schema`, the parser and the checks a session host makes on
every request all come from it, and a unit test parses every example. A game's actions are not in it: they come from
the game, so adding one needs no change to the command, the skills or the tests.

## Adding an action to a game

```blood
impl pulse.App for Boat {
    // ...the rest of the game...
    fn actions() -> Vec<pulse.ActionSpec> {
        let all = pulse.input_actions_named(["camera.orbit"])
        all.push(pulse.ActionSpec {
            name: "sail.trim", purpose: "Pull the sail in or let it out.",
            params: [pulse.Param { name: "amount", help: "how far, from let out (0) to pulled in (1)", min: .Some(0.0), max: .Some(1.0) }],
            effects: "the sail's angle, and so the boat's speed", example: "{\"amount\":0.5}",
        })
        all
    }
    fn unavailable(b: Boat, action: str) -> Option<str> { if action == "sail.trim" && b.anchored { .Some("the boat is at anchor") } else { .None } }
    fn update(mut b: Boat, system: str, step: pulse.Step) {
        if system == "sail" { for a in step.actions { if a.name == "sail.trim" { b.trim = a.number("amount") } } }
    }
}
```

The host has already checked `amount` against its range when the system sees it.

## Games are binaries of their own

`pulse` holds no game, not even the examples. Each game is its own binary, and its `pulse-game.json` says where it
is (`command`, relative to the manifest), the directory it runs in (`root`, which its shader and asset paths are
relative to), what it is for, and its actions and events. `pulse games list` and `pulse session start GAME` look for
manifests in `--project` (the working directory by default) and up to two directories below it, so from the root of
this repository they find the seven examples in `examples/*/` and harbor. For a session, `pulse` starts the binary
with `session host ...`; `pulse capture GAME`, `pulse run GAME`, `pulse describe actions|controls|events --game GAME`,
`pulse verify GAME` and `pulse bench GAME` run it with the same words. A game's host package answers all of that by
calling `pulse.host.game_main<G>`, and answers `verify` (and `bench`) itself first. `just examples` builds the
examples' binaries into `build/examples`.

## A game outside the engine

[`consumers/harbor`](../consumers/harbor) is a game outside this repository's examples: a boat that carries crates
between two piers, with its own actions (`boat.steer`, `sail.trim`, `cargo.load`, `cargo.unload`, `boat.equip`,
`gate.open`, `menu.open`, `menu.choose`), events, entities with generations, a declared schedule, a menu, a voyage
timer, a warehouse gate that is locked until a crate is delivered, and a crate the harbor master will inspect, which
it lists in `pulse.App.hidden`. Its gameplay package uses only
Pulse's public API and has no capabilities; a small host package provides the GPU and physics services and calls
`pulse.host.game_main<harbor.Harbor>`. Its `pulse-game.json` names that binary, so
`pulse session start harbor` starts it like any example. `just harbor` builds it;
`tests/harbor.test.js` drives it as an agent would, and the `pulse-extend` skill shows how to do the same for
another game. Pulse takes bgpu from a submodule, not as a dependency, and Blood takes workspace members only from real directories
inside the project, so a game in a repository of its own vendors Pulse under `third_party/pulse` (a submodule) and
lists the engine's packages there, and bgpu's under `third_party/pulse/third_party/bgpu`, as members of its own
workspace. `tests/external.test.js` builds harbor that way in `build/external/harbor` and drives it with the
installed `pulse` alone.

## Installing pulse and onboarding a project

`just dist` makes a version-matched installation in `build/dist/pulse` (and `build/dist/pulse.tar.gz`): `bin/pulse`
with the skills and assets it reads (no example: each is its own binary), which it finds next to its `bin/` directory. `PULSE_BIN` makes
`tools/bin/pulse` run that binary in the dev container. In a game's project, `pulse onboard` shows what using pulse
adds: the six skills under `skills/` and a block in `AGENTS.md` between `<!-- pulse:begin -->` and
`<!-- pulse:end -->` ([`skills/agents-block.md`](../skills/agents-block.md), the same block as in this repository's
AGENTS.md). It writes only with `--apply`, appends the block to an AGENTS.md that has none, and keeps any skill file
or block someone changed since pulse wrote it (`conflict`, exit 3). Running it again after installing a newer pulse
updates what is still as pulse wrote it. Nothing outside the project is touched.

## What is not built yet

`pulse describe --json` lists it under `unsupported`: a game's state
beyond what it reports, and drawing a 2D user interface (UI bounds are the game's layout; a capture does not show
the menu).
