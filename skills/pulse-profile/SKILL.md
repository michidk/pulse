---
name: pulse-profile
description: Measure where a Pulse game spends its time from the command line - profile a session's next ticks system by system and pass by pass, find the expensive system or draw, compare a candidate on the same seed, ticks and size, and check that it still plays and looks the same. Use when a game is slow, or before and after a change made for speed.
---

# Profile a Pulse game

Use this when a game is slow or when you change something to make it faster. You are done when the candidate is
faster than the baseline by more than the spread between two runs of the same build, on the same game, seed, ticks,
warmup, size and machine, and it still ends with the same digest and draws the same picture.

## Measure a baseline

```sh
pulse session start particles --name base --headless --paused --seed 17 --json
pulse profile --ticks 60 --warmup 5 --session base --out artifacts/base.profile.csv --json
```

`profile` runs the session's next `warmup + ticks` ticks (it needs the developer role and leaves the session paused
at the last one), times every system, and draws every tick off screen with the real renderer. Read:

- `cpu.systems`: each system in the order it runs, with `p50_ms`, `p95_ms`, `mean_ms` and `allocs_per_tick`.
- `cpu.physics`: the physics step. `cpu.tick`: the whole tick, with the host applying input and logging events.
- `render.extract` (the game writes its frame), `render.upload`, `render.submit` (CPU time to hand the pass over),
  `render.wait` (how long the CPU then waited for the GPU), `render.gpu` (the pass by the GPU's own clock, `null`
  when the adapter has no timestamp queries), `render.draws` and `render.instances`; `frame` is tick to tick.
- `software: true` means the adapter is a CPU: `wait` and `gpu` are then CPU time too. Compare runs on this machine
  with each other, and claim nothing about a graphics card.
- `raw` is a CSV with every measured tick. Look at the slow ticks in it, not only at p95: a spike every 60 ticks is
  a different problem from a slow tick every time.

## Find what is expensive

```sh
pulse describe state --session base --json
pulse capture --session base --out artifacts/base.png --json
```

When one system dominates `cpu.systems`, `describe state` says what it reads and writes. When `render.wait` or
`render.gpu` dominates, the draws are the cost: `capture` lists each visible draw with its mesh, shader, entity and
bounds, and `render.instances` says how many instances they hold. Many draws of the same mesh want one instanced
draw; a few huge blended ones want fewer pixels.

## Compare a candidate

Change the game, build it, then measure the candidate from the same start, with the same arguments:

```sh
pulse session start particles --name cand --headless --paused --seed 17 --json
pulse profile --ticks 60 --warmup 5 --session cand --out artifacts/cand.profile.csv --json
```

Here the candidate is the same build, so every difference you see is noise: that is how large a difference must be
before it means something. Compare p50 and p95 of the part you changed, not the mean, and run each side twice on a
shared machine.

## Check that it still plays and looks the same

```sh
pulse capture --session cand --out artifacts/cand.png --json
pulse session stop cand --json
pulse session stop base --json
```

Both profiles ran the same ticks, so their `digest` must be equal: if it is not, the change altered the game, and
`pulse-debug` (record and replay) finds the tick. The two captures must report the same `digest` and `draws`, and
the two PNG files should be the same bytes (`cmp artifacts/base.png artifacts/cand.png`); if only the picture
differs, `pulse pick` says which draw changed.

## What timing itself costs

From the root of the Pulse checkout (it reads the example's shaders from there),
`pulse bench particles --counts 10000 --frames 30 --profiling --json` runs each cloud untimed and timed; `overhead` gives timed over untimed for the update and the whole frame (1.02 is 2
percent slower), and every run of a count must end with the same positions. A session that is not being profiled
pays nothing for it.

## When it goes wrong

- `unavailable`, "cannot draw": no GPU adapter was found. Run `pulse doctor --json`; the message says how many ticks
  ran before the failure.
- `unavailable` for your role: profiling moves the clock, so it needs `--role developer`.
- The numbers jump between two runs of the same build: the machine is busy. Raise `--ticks`, compare p50, run again.
- `cpu.tick` is much larger than the systems and physics together: the time goes to input and events in the host,
  which `tick_allocs` in the CSV may show.
