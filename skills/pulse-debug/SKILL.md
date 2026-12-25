---
name: pulse-debug
description: Find where and why a Pulse game goes wrong from the command line - record a session, replay it to the first tick, entity and field that differ, go back to a tick or fork it, find which draw and entity make a pixel, and try a fix with edits that can be previewed and undone. Use when a Pulse game misbehaves, a replay does not match, or a picture looks wrong.
---

# Debug a Pulse game

A session is deterministic: the same game, seed, size and actions at the same ticks give the same states. Debugging
uses that. Record what happened, play it again, and let the first difference say where it went wrong. Commands that
change the world need the developer role, which is the default in a development build.

## Record what happened

Start the session with `--record`: it then keeps the digest and the changes of every tick (up to 3600 ticks), so a
replay can name the first tick that differs. Without it, only the start and the end can be compared.

```sh
pulse session start harbor --project consumers/harbor --name dbg --headless --paused --seed 17 --record --json
pulse input sail.trim --args '{"amount":1}' --session dbg --json
pulse step 120 --session dbg --json
pulse record --session dbg --out artifacts/dbg.json --json
```

## Play it again

```sh
pulse replay artifacts/dbg.json --json
```

`matched: true` means every kept tick has the same digest. After a change to the game, the same command reports
`diverged_at` (the first tick that differs), and in `differences` each place: `path`, the `entity` and
`entity_name` it belongs to, the `field` inside that entity, and `expected` and `actual`. `repro` is the command that
plays it again to that tick and keeps the session there (`--keep NAME`), so you can inspect it. A difference one
tick after an action usually means the action now applies a tick later or earlier. A recording the game can no
longer play is refused, not compared: another format version (`invalid`), an action the game no longer has
(`unavailable`), or arguments that no longer fit (`invalid`).

## Go back, or try something else from a tick

```sh
pulse restore 60 --session dbg --json
pulse session fork dbg --name dbg-b --tick 30 --json
```

`restore T` takes the session back to tick T and drops what came after; `session fork` starts a second session at
tick T and leaves the first one as it was. Try a change in the fork and compare the two with `inspect state`.

## Which system wrote a value

```sh
pulse track state.game.boat.x --session dbg --json
pulse step 10 --session dbg --json
pulse track --session dbg --json
pulse track --clear --session dbg --json
```

`track PATHS` starts tracing fields under `state.game` (commas between them); every later `track` lists each with
its `value` and the `system` and `tick` that last changed it (null until one does). `describe state` gives the
schedule: the order the systems run in, what each declares it reads and writes, and its `last_run`. Tracing reads
the state after every system, so `--clear` it when you are done.

## A picture that is wrong

```sh
pulse capture --session dbg --out artifacts/dbg-60.png --json
pulse pick 268 248 --session dbg --json
```

`capture` writes the frame as the real renderer draws it, and `visible` lists each draw with its projected
`bounds` and the `entity` it shows. Look at the PNG, find the wrong pixel, and `pick X Y` (pixels from the top left)
says what makes it. Each hit is a draw whose absence changes the pixel, with its entity, mesh, shader, texture,
base color and blend; the opaque draw in front comes first. Then `pulse inspect entity REF` with the hit's `entity`
shows what the game holds for it. When the state is right and the picture is wrong, the fault is in drawing; when
the state is wrong too, replay to find the tick.

## Try a fix in the running game

```sh
pulse describe edits --session dbg --json
pulse edit boat.place --args '{"x":-4,"z":3}' --preview --session dbg --json
pulse edit boat.place --args '{"x":-4,"z":3}' --session dbg --json
pulse undo --session dbg --json
pulse session stop dbg-b --json
pulse session stop dbg --json
```

A game's edits put it into a given state directly. `--preview` returns the changes and the digest after them and
keeps nothing. A commit raises the session's `revision`; pass `--expect-revision R` with the revision the preview
gave, and the edit is refused (`conflict`) if anything changed in between. `--file F` makes a list of edits, all of
them or none. `undo` takes back the last commit while nothing else has happened since. A recording keeps edits, so a
replay makes them again.

When you know what must hold, write it as a scenario (the `pulse-test` skill), so the fault cannot come back
unnoticed.
