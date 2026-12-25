// Held controls through real sessions: counted holds, taps, sticks, refusals, and the rule that a control held by a
// `pulse play` connection is let go when that connection ends, by end of input or by the client being killed.
// Run: `just test-session` (needs build/pulse; uses tools/bin/pulse).
import { afterAll, describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const prefix = `c${process.pid}`;
// Whether build/pulse runs here, or tools/bin/pulse goes through the dev container.
// As tools/bin/pulse decides: the binary itself where it runs, unless PULSE_CONTAINER asks for the dev container.
const native = !process.env.PULSE_CONTAINER && Bun.spawnSync([join(root, "build/pulse"), "--version"]).exitCode === 0;

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const text = r.stdout.toString().trim();
  return { code: r.exitCode, json: JSON.parse(text), text };
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${r.text}`);
  return r.json;
}

const started = [];
function start(name, game = "cube") {
  const full = `${prefix}-${name}`;
  started.push(full);
  ok("session", "start", game, "--name", full, "--headless", "--paused", "--seed", "17");
  return full;
}

afterAll(() => {
  for (const s of started) Bun.spawnSync([pulseBin, "session", "stop", s, "--json"], { cwd: root });
});

const yaw = (s) => ok("inspect", "state", "--session", s).result.state.game.orbit.yaw;
const released = (s) => ok("events", "--session", s, "--limit", "1000").result.events.filter((e) => e.name === "input.released");

/** A running `pulse play` with a reader for its reply lines. */
function play(session) {
  const proc = Bun.spawn([pulseBin, "play", session], { cwd: root, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const reader = proc.stdout.getReader();
  let buffered = "";
  const decoder = new TextDecoder();
  return {
    proc,
    async send(line) {
      proc.stdin.write(`${line}\n`);
      proc.stdin.flush();
      while (!buffered.includes("\n")) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`play ended before replying to: ${line}`);
        buffered += decoder.decode(value);
      }
      const at = buffered.indexOf("\n");
      const reply = JSON.parse(buffered.slice(0, at));
      buffered = buffered.slice(at + 1);
      return reply;
    },
    /** Kills the client process itself, as an aborted agent would be. */
    kill() {
      if (native) proc.kill(9);
      else Bun.spawnSync(["docker", "exec", `pulse-dev-${process.getuid()}`, "pkill", "-KILL", "-f", `play ${session}`]);
    },
  };
}

/** Waits until the session has let go of every control, or gives up after five seconds. */
async function untilReleased(s) {
  for (let i = 0; i < 50; i++) {
    if (ok("session", "status", "--session", s).result.held.length === 0) return;
    await Bun.sleep(100);
  }
  throw new Error(`${s} still holds ${JSON.stringify(ok("session", "status", "--session", s).result.held)}`);
}

describe.skipIf(!examplesBuilt)("controls", () => {
  test("a counted hold acts on exactly that many ticks, then ends by itself", () => {
    const s = start("count");
    const before = yaw(s);
    const pressed = ok("press", "Right", "--ticks", "10", "--session", s).result;
    expect(pressed).toMatchObject({ control: "Right", action: "camera.orbit", ticks: 10, until: "ticks", applies_from_tick: 1 });
    ok("step", "15", "--session", s);
    expect(yaw(s) - before).toBeCloseTo(10 * 0.03, 4);
    expect(ok("session", "status", "--session", s).result.held).toEqual([]);
    expect(released(s).map((e) => [e.tick, e.data])).toEqual([[10, { control: "Right", reason: "expired" }]]);
  });

  test("simultaneous controls apply at the same tick and add up; a stick scales by its value", () => {
    const s = start("both");
    const before = yaw(s);
    ok("press", "Right", "--ticks", "4", "--session", s);
    ok("press", "stick.x", "--value", "-0.5", "--ticks", "4", "--session", s);
    ok("step", "4", "--session", s);
    // 0.03 radians from the key, and half of 3 degrees the other way from the stick, each tick.
    expect(yaw(s) - before).toBeCloseTo(4 * (0.03 - (1.5 * Math.PI) / 180), 4);
  });

  test("refusals: an open hold outside play, an unknown control, a value for a key, a control the game does not read", () => {
    const s = start("refuse");
    const open = pulse("press", "Right", "--session", s);
    expect([open.code, open.json.status]).toEqual([2, "invalid"]);
    expect(open.json.error.hint).toContain("pulse play");
    expect(pulse("press", "F13", "--ticks", "1", "--session", s).code).toBe(2);
    expect(pulse("press", "Right", "--value", "0.5", "--ticks", "1", "--session", s).code).toBe(2);
    const tri = start("tri", "triangle");
    const unread = pulse("press", "Right", "--ticks", "1", "--session", tri);
    expect([unread.code, unread.json.status]).toEqual([4, "unavailable"]);
    expect(ok("describe", "controls", "--session", tri).result.every((c) => !c.read_by_game)).toBe(true);
  });

  test("controls held through play are let go when its input ends", async () => {
    const s = start("eof");
    const p = play(s);
    const held = await p.send("press Right");
    expect(held.status).toBe("ok");
    expect(held.result.until).toBe("released or disconnected");
    expect((await p.send("press --help")).status).toBe("invalid");
    const before = yaw(s);
    expect((await p.send("step 5 --role developer")).result.to).toBe(5);
    expect(yaw(s) - before).toBeCloseTo(5 * 0.03, 4);
    p.proc.stdin.end();
    expect(await p.proc.exited).toBe(2);
    await untilReleased(s);
    expect(released(s).map((e) => e.data)).toEqual([{ control: "Right", reason: "disconnect" }]);
  });

  test("controls held through play are let go when the client is killed, and time moves them no more", async () => {
    const s = start("abort");
    const p = play(s);
    expect((await p.send("press Right")).status).toBe("ok");
    expect((await p.send("press Up")).status).toBe("ok");
    expect(ok("session", "status", "--session", s).result.held.map((h) => h.control)).toEqual(["Right", "Up"]);
    p.kill();
    await p.proc.exited;
    await untilReleased(s);
    expect(released(s).map((e) => e.data)).toEqual([
      { control: "Right", reason: "disconnect" },
      { control: "Up", reason: "disconnect" },
    ]);
    const before = yaw(s);
    ok("step", "10", "--session", s);
    expect(yaw(s)).toBe(before);
  });

  test("release lets go at once, and reset lets go of everything", () => {
    const s = start("release");
    ok("press", "Right", "--ticks", "100", "--session", s);
    ok("press", "Up", "--ticks", "100", "--session", s);
    expect(ok("release", "Right", "--session", s).result).toEqual({ released: ["Right"], held: [expect.objectContaining({ control: "Up", ticks_left: 100 })] });
    expect(ok("release", "Right", "--session", s).result.released).toEqual([]);
    ok("reset", "--session", s);
    expect(released(s).map((e) => e.data.reason)).toEqual(["release", "reset"]);
  });
});

describe.skipIf(!examplesBuilt)("device events", () => {
  const event = (s, ...args) => ok("event", ...args, "--session", s).result;
  const game = (s) => ok("inspect", "state", "--session", s).result.state.game;

  test("a key held for some ticks turns the camera as the control it is bound to", () => {
    const [byKey, byControl] = [start("key"), start("key-control")];
    expect(event(byKey, "key-down", "--key", "Right", "--ticks", "10").effects).toEqual(["pressed Right"]);
    ok("press", "Right", "--ticks", "10", "--session", byControl);
    for (const s of [byKey, byControl]) ok("step", "12", "--session", s);
    expect(ok("inspect", "state", "--session", byKey).result.digest).toBe(ok("inspect", "state", "--session", byControl).result.digest);
  });

  test("a drag with the left button turns the camera; the wheel zooms; a move the game does not read is ignored", () => {
    const s = start("drag");
    const before = game(s).orbit;
    event(s, "button-down");
    expect(event(s, "move", "--x", "400", "--y", "300").effects).toEqual(["ignored pointer.move: cube does not read it"]);
    expect(event(s, "move", "--x", "600", "--y", "300").effects).toEqual(["queued camera.orbit", "ignored pointer.move: cube does not read it"]);
    event(s, "button-up");
    expect(event(s, "move", "--x", "200", "--y", "100").effects).toEqual(["ignored pointer.move: cube does not read it"]);
    expect(event(s, "scroll", "--lines", "2").effects).toEqual(["queued camera.zoom"]);
    ok("step", "1", "--session", s);
    const after = game(s).orbit;
    // 200 of 800 pixels to the right is a quarter of DRAG_DEGREES (180): 45 degrees to the left.
    expect(after.yaw - before.yaw).toBeCloseTo(-Math.PI / 4, 4);
    expect(after.distance / before.distance).toBeCloseTo(0.81, 4);
  });

  test("the pointer and typed number keys reach a game that reads them", () => {
    const s = start("pointer", "particles");
    expect(event(s, "move", "--x", "160", "--y", "300").effects).toEqual(["queued pointer.move"]);
    expect(event(s, "text", "--text", "1").effects).toEqual(["pressed 1"]);
    ok("step", "1", "--session", s);
    const g = game(s);
    expect(g.particles).toBe(1000);
    expect(g.attractor[0]).toBeLessThan(-1);
  });

  test("refusals: a key that does not exist, a move outside the picture, an open hold outside play; an unbound key does nothing", () => {
    const s = start("refused");
    expect(pulse("event", "key-down", "--key", "q", "--session", s).code).toBe(2);
    expect(pulse("event", "move", "--x", "900", "--y", "10", "--session", s).code).toBe(2);
    expect(pulse("event", "key-down", "--key", "Right", "--session", s).json.status).toBe("invalid");
    expect(event(s, "key-down", "--key", "Q").effects).toEqual(["nothing: no control is bound to that"]);
  });

  test("a key held through play is let go by its key-up", async () => {
    const s = start("play-key");
    const p = play(s);
    expect((await p.send("event key-down --key Right")).result.effects).toEqual(["pressed Right"]);
    const before = yaw(s);
    await p.send("step 5 --role developer");
    expect((await p.send("event key-up --key Right")).result.effects).toEqual(["released Right"]);
    await p.send("step 5 --role developer");
    expect(yaw(s) - before).toBeCloseTo(5 * 0.03, 4);
    p.proc.stdin.end();
    await p.proc.exited;
  });
});

describe.skipIf(!examplesBuilt)("an example's UI", () => {
  test("the particles report their size buttons, and taking a button's action selects it", () => {
    const s = start("ui", "particles");
    const ui = ok("inspect", "ui", "--session", s).result.ui;
    expect([ui.role, ui.children.map((b) => [b.label, b.selected])]).toEqual(["toolbar", [["1000 particles", false], ["10000 particles", true], ["100000 particles", false]]]);
    const first = ui.children[0];
    ok("input", first.action, "--args", JSON.stringify(first.args), "--session", s);
    ok("step", "1", "--session", s);
    expect(ok("inspect", "ui", "--session", s).result.ui.children.map((b) => b.selected)).toEqual([true, false, false]);
    expect(pulse("inspect", "ui", "--session", start("ui-cube")).json.status).toBe("unavailable");
  });
});
