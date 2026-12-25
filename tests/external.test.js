// A game in a project of its own, driven by the installed pulse (`just dist`) and nothing else from this checkout:
// harbor is copied into build/external/harbor with its own workspace, which vendors the engine's packages under
// third_party/pulse as a submodule would, and is built there. Then `pulse onboard` adds the skills and the AGENTS.md
// block, and the game is discovered, played, recorded, replayed and tested from that directory.
// Run: `just test-session` (it builds the installation and this project first; about a minute).
import { beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const project = join(root, "build/external/harbor");
const installed = join(root, "build/dist/pulse/bin/pulse");
const name = `ext${process.pid}`;

const packages = ["pulse", "host", "gpu", "physics", "platform", "render", "gltf"].map((p) => `pkg/${p}`);
const bgpu = ["bgpu", "bgpu-core", "bgpu-hal", "bgpu-types", "bgpu-vk", "bgpu-d3d12", "bgpu-window", "bnaga"].map((p) => `third_party/bgpu/pkg/${p}`);

function pulse(args, env = {}) {
  const r = Bun.spawnSync([join(root, "tools/bin/pulse"), ...args, "--json"], { cwd: project, stdout: "pipe", stderr: "pipe", env: { ...process.env, PULSE_BIN: installed, PULSE_SKILLS_DIR: "", ...env } });
  return { code: r.exitCode, json: JSON.parse(r.stdout.toString().trim()) };
}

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
  writeFileSync(join(project, "workspace.blood"), `Workspace {\n    members: [${members.map((m) => JSON.stringify(m)).join(", ")}]\n    toolchain: "0.0.19"\n}\n`);
  mkdirSync(join(project, "scenarios"));
  writeFileSync(join(project, "scenarios/delivery.pulse"), readFileSync(join(root, "scenarios/harbor-delivery.pulse"), "utf8").replace("project ../consumers/harbor", "project .."));
  writeFileSync(join(project, "AGENTS.md"), "# Harbor\n\nOur own notes.\n");
  const built = Bun.spawnSync([join(root, "tools/bl"), "blood", "build", "harbor.host.main", "-o", "build/harbor", "--release"], { cwd: project, stdout: "pipe", stderr: "pipe" });
  if (built.exitCode !== 0) throw new Error(`the external project does not build: ${built.stderr.toString()}${built.stdout.toString()}`);
}, 600000);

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
    ok(["session", "start", "harbor", "--project", ".", "--name", name, "--headless", "--paused", "--seed", "17", "--record"]);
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
});
