// The harbor game in consumers/harbor: a game outside the engine, known to the pulse command only from its
// pulse-game.json and driven only through its own actions. Its actions, refusals and menu come from the game; its crates
// are entities whose references go stale when they move; a retried action that spawns runs once.
// Run: `just test-session` (needs build/pulse and consumers/harbor/build/harbor).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const project = join(root, "consumers/harbor");
const s = `h${process.pid}`;

function pulse(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

function ok(...args) {
  const r = pulse(...args);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${JSON.stringify(r.json)}`);
  return r.json;
}

const at = (...args) => ok(...args, "--session", s);
const game = () => at("inspect", "state").result.state.game;

beforeAll(() => {
  ok("session", "start", "harbor", "--project", project, "--name", s, "--headless", "--paused");
});

afterAll(() => {
  Bun.spawnSync([pulseBin, "session", "stop", s, "--json"], { cwd: root });
});

describe("harbor, a game outside the engine", () => {
  test("it is found by its manifest, and its own actions come from the game", () => {
    const games = ok("games", "list", "--project", project).result.games;
    expect(games.find((g) => g.name === "harbor").source).toBe(`${project}/pulse-game.json`);
    const actions = at("describe", "actions").result;
    expect(actions.map((a) => a.name)).toEqual(["camera.orbit", "boat.steer", "sail.trim", "cargo.load", "cargo.unload", "boat.equip", "gate.open", "menu.open", "menu.choose"]);
    expect(actions.find((a) => a.name === "sail.trim")).toMatchObject({ source: "game", available: true });
    expect(actions.find((a) => a.name === "cargo.unload")).toMatchObject({ available: false, reason: "the boat is not docked at the east pier" });
    const schedule = at("describe", "state").result.schedule;
    expect(schedule.find((x) => x.system === "sail")).toEqual({ system: "sail", reads: ["boat.trim", "boat.anchored", "boat.aground", "cargo"], writes: ["boat.speed", "voyage"], last_run: "not yet: the clock is at tick 0" });
  });

  test("its checks are the game's: a trim out of range is invalid, unloading at home is unavailable", () => {
    const bad = pulse("input", "sail.trim", "--args", '{"amount":2}', "--session", s);
    expect([bad.code, bad.json.status]).toEqual([2, "invalid"]);
    const early = pulse("input", "cargo.unload", "--session", s);
    expect([early.code, early.json.error.message]).toEqual([4, "cargo.unload cannot be taken now: the boat is not docked at the east pier"]);
  });

  test("a crate's reference goes stale when it is loaded, and a retried load runs once", () => {
    at("step", "1");
    expect(game().docked).toBe("home");
    const crates = at("query", "--has", "cargo", "--fields", "cargo.place").result;
    expect(crates.total).toBe(3);
    const first = crates.entities[0];
    expect(first).toMatchObject({ ref: "g1.e1.v1", components: { "cargo.place": "dock" } });
    // The reply to the first try is lost; the retry with the same id gives the same reply and queues nothing more.
    const a = at("input", "cargo.load", "--request-id", "load-1");
    const b = at("input", "cargo.load", "--request-id", "load-1");
    expect(b).toEqual(a);
    at("step", "1");
    expect(game().in_hold).toBe(1);
    expect(at("events", "--limit", "1000").result.events.filter((e) => e.name === "cargo.loaded").length).toBe(1);
    // The loaded crate is aboard the boat: a relationship, a tag and a distance find it.
    const aboard = at("query", "--related", "aboard:g1.e0.v1").result;
    expect(aboard.entities.map((e) => e.ref)).toEqual(["g1.e1.v2"]);
    expect(at("query", "--tag", "cargo").result.total).toBe(3);
    const boat = at("inspect", "entity", "g1.e0.v1").result.components.transform.position;
    expect(at("query", "--tag", "cargo", "--near", boat.join(","), "--within", "1").result.entities.map((e) => e.ref)).toEqual(["g1.e1.v2"]);
    const page = at("query", "--tag", "cargo", "--limit", "1").result;
    expect(at("query", "--tag", "cargo", "--after", page.next, "--revision", String(page.revision)).result.entities.length).toBe(2);
    const stale = pulse("inspect", "entity", first.ref, "--session", s);
    expect([stale.code, stale.json.status]).toEqual([3, "conflict"]);
    expect(stale.json.error.message).toContain("now generation 2");
    expect(at("inspect", "entity", "g1.e1.v2", "--fields", "cargo.place").result.components).toEqual({ "cargo.place": "hold" });
  });

  test("the menu is a UI tree whose buttons name the action they send, and it holds the boat while open", () => {
    at("input", "menu.open");
    at("step", "1");
    const ui = at("inspect", "ui").result.ui;
    expect(ui).toMatchObject({ role: "menu", open: true });
    expect(ui.children.map((c) => [c.label, c.action, c.args])).toEqual([
      ["Resume", "menu.choose", { item: 1 }],
      ["Drop anchor", "menu.choose", { item: 2 }],
    ]);
    expect(pulse("input", "sail.trim", "--args", '{"amount":1}', "--session", s).json.error.message).toContain("the menu is open");
    const resume = ui.children[0];
    at("input", resume.action, "--args", JSON.stringify(resume.args));
    at("step", "1");
    expect(game().menu_open).toBe(false);
  });

  test("pulse ui clicks a menu button through the hit test, and refuses hidden targets and empty points", () => {
    const hidden = pulse("ui", "click", "--id", "menu", "--session", s);
    expect([hidden.code, hidden.json.error.message]).toEqual([4, "menu is hidden"]);
    expect(pulse("ui", "click", "--id", "menu.resume", "--session", s).json.error.message).toContain("hidden node hides what it holds");
    at("input", "menu.open");
    at("step", "1");
    const seen = at("observe").result;
    expect(seen.screen).toBe("Harbor");
    expect(seen.ui.map((t) => [t.id, t.action, t.covered_by])).toEqual([["menu.resume", "menu.choose", false], ["menu.anchor", "menu.choose", false]]);
    const clicked = at("ui", "click", "--label", "Resume").result;
    expect([clicked.node.id, clicked.focus, clicked.effects.at(-1)]).toEqual(["menu.resume", "menu.resume", "queued menu.choose"]);
    expect(pulse("ui", "click", "--x", "10", "--y", "10", "--session", s).json.error.message).toContain("no visible node is at that point");
    expect(at("ui", "navigate").result.focus).toBe("menu.anchor");
    at("step", "1");
    expect(game().menu_open).toBe(false);
  });

  test("observe names the actor, what is near it, the objectives and what can be done now", () => {
    const seen = at("observe").result;
    expect(seen.actor.name).toBe("boat");
    expect(seen.nearby.length).toBeGreaterThan(0);
    expect(seen.nearby.every((n, i) => i === 0 || n.distance >= seen.nearby[i - 1].distance)).toBe(true);
    expect(seen.objectives).toEqual([{ label: "Deliver a crate to the east pier", done: false, progress: "0 delivered" }]);
    expect(seen.actions.available).toContain("boat.steer");
    expect(seen.actions.unavailable.find((a) => a.name === "gate.open").reason).toContain("locked");
  });

  test("an agent's loop sails to the east pier and delivers the crate, and tracing names who wrote what", () => {
    const old = at("query", "--tag", "cargo", "--limit", "1").result;
    expect(pulse("track", "state.game.boat.x", "--role", "observer", "--session", s).code).toBe(4);
    expect(pulse("track", "state.tick", "--session", s).code).toBe(2);
    expect(at("track", "state.game.boat.x,state.game.delivered").result.fields.map((f) => f.system)).toEqual([null, null]);
    at("input", "sail.trim", "--args", '{"amount":1}');
    while (game().boat.x < 9) at("step", "30");
    at("input", "sail.trim", "--args", '{"amount":0}');
    const cursor = at("observe").result.cursor;
    const docked = at("wait", "--event", "boat.docked", "--since", cursor, "--max-ticks", "600").result;
    expect(docked.event.data).toEqual({ pier: "east" });
    at("input", "cargo.unload");
    at("step", "1");
    expect(game()).toMatchObject({ docked: "east", delivered: 1, in_hold: 0 });
    const traced = at("track");
    expect(traced.result.fields.map((f) => [f.path, f.system])).toEqual([["state.game.boat.x", "steer"], ["state.game.delivered", "actions"]]);
    expect(traced.result.fields[1]).toMatchObject({ value: 1, tick: traced.tick });
    expect(at("track", "--clear").result.fields).toEqual([]);
    const stale = pulse("query", "--tag", "cargo", "--after", old.next, "--revision", String(old.revision), "--session", s);
    expect([stale.code, stale.json.error.message]).toEqual([3, expect.stringContaining("could skip or repeat")]);
    const shot = at("capture", "--out", join(root, "build/test-session", `${s}.png`)).result;
    expect(shot.visible.length).toBeGreaterThan(5);
  }, 60000);
});
