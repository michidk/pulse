// A game in a project of its own, driven by the installed pulse (`just dist`) and nothing else from this checkout:
// harbor is copied into build/external/harbor with its own workspace, which vendors the engine's packages under
// third_party/pulse as a submodule would, and is built there. Then `pulse onboard` adds the skills and the AGENTS.md
// block, and the game is discovered, played, recorded, replayed and tested from that directory. The final acceptance
// checks follow: roles and a hidden field, a locked gate, an equip rule shared by every input path, a one-tick defect
// built into the game and a visual-only defect in its shader, forbidden events, a removed action, and what all of it cost, which is
// written to build/acceptance/harbor-metrics.json.
// Run: `just test-session` (it builds the installation and this project first; about two minutes).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const project = join(root, "build/external/harbor");
const installed = join(root, "build/dist/pulse/bin/pulse");
const name = `ext${process.pid}`;

const packages = ["pulse", "host", "gpu", "physics", "platform", "render", "gltf"].map((p) => `pkg/${p}`);
const bgpu = ["bgpu", "bgpu-core", "bgpu-hal", "bgpu-types", "bgpu-vk", "bgpu-d3d12", "bgpu-metal", "bgpu-gl", "bgpu-window", "bnaga"].map((p) => `third_party/bgpu/pkg/${p}`);

const metrics = { commands: 0, failed: 0, response_bytes: 0, by_command: {} };

function pulse(args, env = {}) {
  const r = Bun.spawnSync([join(root, "tools/bin/pulse"), ...args, "--json"], { cwd: project, stdout: "pipe", stderr: "pipe", env: { ...process.env, PULSE_BIN: installed, PULSE_SKILLS_DIR: "", ...env } });
  const out = r.stdout.toString();
  const word = ["session", "inspect", "describe", "skills", "games"].includes(args[0]) ? `${args[0]} ${args[1]}` : args[0];
  metrics.commands += 1;
  metrics.response_bytes += out.length;
  if (r.exitCode !== 0) metrics.failed += 1;
  metrics.by_command[word] = (metrics.by_command[word] ?? 0) + 1;
  return { code: r.exitCode, json: JSON.parse(out.trim()), bytes: out.length };
}

function build(output) {
  const built = Bun.spawnSync([join(root, "tools/bl"), "blood", "build", "harbor.host.main", "-o", output, "--release"], { cwd: project, stdout: "pipe", stderr: "pipe" });
  if (built.exitCode !== 0) throw new Error(`the external project does not build: ${built.stderr.toString()}${built.stdout.toString()}`);
}

/** Points the game's manifest at another build of it. */
function use(binary) {
  const manifest = JSON.parse(readFileSync(join(project, "pulse-game.json"), "utf8"));
  manifest.command = [binary];
  writeFileSync(join(project, "pulse-game.json"), JSON.stringify(manifest, null, 2));
}

const ms = (since) => Math.round(performance.now() - since);

function ok(args, env) {
  const r = pulse(args, env);
  if (r.code !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.code}: ${JSON.stringify(r.json)}`);
  return r.json.result;
}

beforeAll(() => {
  rmSync(join(root, "build/external"), { recursive: true, force: true });
  mkdirSync(project, { recursive: true });
  for (const f of ["game", "host", "harbor.wgsl", "pulse-game.json"]) cpSync(join(root, "consumers/harbor", f), join(project, f), { recursive: true });
  for (const p of [...packages, ...bgpu, "LICENSE"]) cpSync(join(root, p), join(project, "third_party/pulse", p), { recursive: true });
  cpSync(join(root, "package.lock"), join(project, "package.lock"));
  const members = ["game", "host", ...[...packages, ...bgpu].map((p) => `third_party/pulse/${p}`)];
  writeFileSync(join(project, "workspace.blood"), `Workspace {\n    members: [${members.map((m) => JSON.stringify(m)).join(", ")}]\n    toolchain: "0.0.22"\n}\n`);
  mkdirSync(join(project, "scenarios"));
  writeFileSync(join(project, "scenarios/delivery.pulse"), readFileSync(join(root, "scenarios/harbor-delivery.pulse"), "utf8").replace("project ../consumers/harbor", "project .."));
  writeFileSync(join(project, "AGENTS.md"), "# Harbor\n\nOur own notes.\n");
  const started = performance.now();
  build("build/harbor");
  metrics.cold_build_ms = ms(started);
}, 600000);

afterAll(() => {
  mkdirSync(join(root, "build/acceptance"), { recursive: true });
  writeFileSync(join(root, "build/acceptance/harbor-metrics.json"), JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics));
});

describe("a game in its own project, with the installed pulse", () => {
  test("onboard shows what it adds, writes it only with --apply, keeps the project's notes and never overwrites an edit", () => {
    const preview = ok(["onboard"]);
    expect(preview.applied).toBe(false);
    expect(preview.files.map((f) => [f.path.replace(/^\.\//, ""), f.action])).toEqual([
      ...["pulse-debug", "pulse-explore", "pulse-extend", "pulse-play", "pulse-profile", "pulse-test"].map((s) => [`skills/${s}/SKILL.md`, "create"]),
      ["AGENTS.md", "append"],
    ]);
    expect(readFileSync(join(project, "AGENTS.md"), "utf8")).toBe("# Harbor\n\nOur own notes.\n");
    ok(["onboard", "--apply"]);
    const agents = readFileSync(join(project, "AGENTS.md"), "utf8");
    expect(agents.startsWith("# Harbor\n\nOur own notes.\n\n<!-- pulse:begin -->")).toBe(true);
    expect(agents).toContain("pulse-profile");
    expect(ok(["onboard"]).files.every((f) => f.action === "keep")).toBe(true);
    expect(ok(["skills", "check"], { PULSE_SKILLS_DIR: join(project, "skills") }).problems).toEqual([]);
    const edited = agents.replace("no network and no model", "no network, no model, and our own rule");
    writeFileSync(join(project, "AGENTS.md"), edited);
    const r = pulse(["onboard", "--apply"]);
    expect(r.code).toBe(3);
    expect(r.json.result.files.find((f) => f.path.endsWith("AGENTS.md")).action).toBe("conflict");
    expect(readFileSync(join(project, "AGENTS.md"), "utf8")).toBe(edited);
  });

  test("the game is found, played, recorded, replayed and tested from its directory", () => {
    expect(ok(["games", "list", "--project", "."]).games.map((g) => g.name)).toContain("harbor");
    const cold = performance.now();
    ok(["session", "start", "harbor", "--project", ".", "--name", name, "--headless", "--paused", "--seed", "17", "--record"]);
    metrics.cold_start_ms = ms(cold);
    try {
      expect(ok(["describe", "actions", "--session", name]).map((a) => a.name)).toContain("sail.trim");
      ok(["input", "sail.trim", "--args", '{"amount":1}', "--session", name]);
      ok(["step", "60", "--session", name]);
      mkdirSync(join(project, "artifacts"), { recursive: true });
      ok(["record", "--session", name, "--out", "artifacts/sail.json"]);
    } finally {
      pulse(["session", "stop", name]);
    }
    expect(ok(["replay", "artifacts/sail.json"]).matched).toBe(true);
    const t = ok(["test", "scenarios/delivery.pulse"]);
    expect([t.passed, t.goals.map((g) => g.met_at)]).toEqual([true, [342, 360]]);
  });

  test("a developer reads every field, the voyage timer too; a player gets no hidden target, no recording and no way past the gate", () => {
    const s = `${name}-roles`;
    ok(["session", "start", "harbor", "--project", ".", "--name", s, "--headless", "--paused", "--seed", "17"]);
    try {
      // Fitting the lantern is refused the same way through every path until the boat has docked at the home pier.
      const refused = pulse(["input", "boat.equip", "--role", "player", "--session", s]);
      expect([refused.code, refused.json.error.message]).toEqual([4, expect.stringContaining("only at the home pier")]);
      writeFileSync(join(project, "equip.json"), JSON.stringify([{ op: "input", action: "boat.equip" }]));
      const batched = pulse(["batch", "--file", "equip.json", "--role", "player", "--session", s]);
      expect([batched.code, batched.json.error.message]).toEqual([4, expect.stringContaining("only at the home pier")]);
      ok(["step", "1", "--session", s]);
      ok(["input", "boat.equip", "--role", "player", "--session", s]);
      ok(["input", "cargo.load", "--role", "player", "--session", s]);
      ok(["step", "1", "--session", s]);
      ok(["input", "sail.trim", "--args", '{"amount":1}', "--role", "player", "--session", s]);
      ok(["step", "30", "--session", s]);
      const dev = ok(["inspect", "state", "--session", s]);
      expect([dev.state.game.voyage, dev.state.game.inspection, dev.state.game.lantern, dev.hidden]).toEqual([31, 2, true, undefined]);
      const player = ok(["inspect", "state", "--role", "player", "--session", s]);
      expect([player.state.game.voyage, player.state.game.inspection, player.hidden]).toEqual([31, undefined, ["game.inspection"]]);
      expect(player.digest).not.toBe(dev.digest);
      writeFileSync(join(project, "peek.json"), JSON.stringify([{ op: "assert", path: "state.game.inspection", equals: 2 }]));
      expect(pulse(["batch", "--file", "peek.json", "--role", "player", "--session", s]).code).toBe(1);
      expect(pulse(["batch", "--file", "peek.json", "--session", s]).code).toBe(0);
      expect(pulse(["record", "--out", "artifacts/peek.json", "--role", "player", "--session", s]).code).toBe(4);
      const gate = pulse(["input", "gate.open", "--role", "player", "--session", s]);
      expect([gate.code, gate.json.error.message]).toEqual([4, expect.stringContaining("locked until a crate is delivered")]);
      expect(pulse(["input", "gate.open", "--session", s]).code).toBe(4);
      expect(pulse(["edit", "boat.place", "--args", '{"x":9,"z":0}', "--role", "player", "--session", s]).code).toBe(4);
      // A targeted read against the whole state, in bytes.
      metrics.targeted_read_bytes = pulse(["query", "--has", "cargo", "--fields", "cargo.place", "--session", s]).bytes;
      metrics.full_dump_bytes = pulse(["inspect", "state", "--session", s]).bytes;
    } finally {
      pulse(["session", "stop", s]);
    }
  });

  test("a defect of one field for one tick is found by replay though the end matches; a visual-only defect by the picture though every digest matches", () => {
    const s = `${name}-good`;
    // Each action is queued, then that many ticks run: the delivery scenario's actions at ticks 2, 3, 311 and 360.
    const winning = [[1, "cargo.load", "{}"], [308, "sail.trim", '{"amount":1}'], [49, "sail.trim", '{"amount":0}'], [40, "cargo.unload", "{}"]];
    ok(["session", "start", "harbor", "--project", ".", "--name", s, "--headless", "--paused", "--seed", "17", "--record"]);
    let end;
    try {
      ok(["step", "1", "--session", s]);
      for (const [ticks, action, args] of winning) {
        if (action) ok(["input", action, "--args", args, "--session", s]);
        ok(["step", String(ticks), "--session", s]);
      }
      expect(ok(["inspect", "state", "--session", s]).state.game.delivered).toBe(1);
      ok(["record", "--out", "artifacts/good.json", "--session", s]);
      end = ok(["capture", "--out", "artifacts/good.png", "--session", s]);
    } finally {
      pulse(["session", "stop", s]);
    }
    const source = readFileSync(join(project, "game/harbor.blood"), "utf8");
    const shader = readFileSync(join(project, "harbor.wgsl"), "utf8");
    expect(shader.includes("object.ambient.rgb + object.light_color.rgb * facing")).toBe(true);
    const patched = (from, to) => {
      expect(source.includes(from)).toBe(true);
      writeFileSync(join(project, "game/harbor.blood"), source.replace(from, to));
    };
    try {
      // One tick: the gate is open during tick 100 only.
      patched("priv fn apply_actions(mut h: Harbor, step: pulse.Step) {\n", "priv fn apply_actions(mut h: Harbor, step: pulse.Step) {\n    if step.tick == 100 || step.tick == 101 { h.gate_open = !h.gate_open }\n");
      const edited = performance.now();
      build("build/harbor-tick");
      use("build/harbor-tick");
      const replay = pulse(["replay", "artifacts/good.json"]);
      metrics.edit_to_verification_ms = ms(edited);
      expect(replay.code).toBe(1);
      expect([replay.json.result.diverged_at, replay.json.result.differences.map((d) => d.path)]).toEqual([100, ["game.gate_open"]]);
      const t = ok(["test", "scenarios/delivery.pulse"]);
      expect(t.passed).toBe(true);
      // Visual only: the shader drops the ambient light, which no state or digest holds.
      writeFileSync(join(project, "game/harbor.blood"), source);
      use("build/harbor");
      writeFileSync(join(project, "harbor.wgsl"), shader.replace("object.ambient.rgb + object.light_color.rgb * facing", "object.light_color.rgb * facing"));
      const same = ok(["replay", "artifacts/good.json", "--keep", `${name}-visual`]);
      expect(same.matched).toBe(true);
      const shot = ok(["capture", "--out", "artifacts/visual.png", "--session", `${name}-visual`]);
      pulse(["session", "stop", `${name}-visual`]);
      expect(shot.digest).toBe(end.digest);
      expect(Buffer.compare(readFileSync(join(project, "artifacts/visual.png")), readFileSync(join(project, "artifacts/good.png")))).not.toBe(0);
      // The control: the good shader draws the same bytes again.
      writeFileSync(join(project, "harbor.wgsl"), shader);
      ok(["replay", "artifacts/good.json", "--keep", `${name}-again`]);
      ok(["capture", "--out", "artifacts/again.png", "--session", `${name}-again`]);
      pulse(["session", "stop", `${name}-again`]);
      expect(Buffer.compare(readFileSync(join(project, "artifacts/again.png")), readFileSync(join(project, "artifacts/good.png")))).toBe(0);
    } finally {
      writeFileSync(join(project, "game/harbor.blood"), source);
      writeFileSync(join(project, "harbor.wgsl"), shader);
      use("build/harbor");
    }
  }, 300000);

  test("a forbidden event fails a winning run, a missing action fails the goal, and a developer's edits cannot certify it", () => {
    const text = readFileSync(join(project, "scenarios/delivery.pulse"), "utf8");
    writeFileSync(join(project, "scenarios/forbidden.pulse"), `${text}forbid boat.docked\n`);
    const forbidden = pulse(["test", "scenarios/forbidden.pulse"]);
    expect([forbidden.code, forbidden.json.result.failure.kind]).toEqual([1, "forbidden_event"]);
    writeFileSync(join(project, "scenarios/missing.pulse"), text.replace("at 360 cargo.unload\n", ""));
    const missing = pulse(["test", "scenarios/missing.pulse"]);
    expect([missing.code, missing.json.result.failure.kind]).toEqual([1, "deadline"]);
    const s = `${name}-edited`;
    ok(["session", "start", "harbor", "--project", ".", "--name", s, "--headless", "--paused", "--seed", "17"]);
    try {
      ok(["edit", "boat.place", "--args", '{"x":11,"z":0}', "--session", s]);
      const again = pulse(["test", "scenarios/missing.pulse", "--session", s]);
      expect([again.code, again.json.result.passed, again.json.result.failure.kind]).toEqual([1, false, "deadline"]);
    } finally {
      pulse(["session", "stop", s]);
    }
  });
});
