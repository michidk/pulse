// The skills that ship with pulse: every `pulse` command they show runs and succeeds, in order, against real
// sessions; `pulse skills check` catches a broken one; `pulse skills export` never overwrites a file someone edited.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EXAMPLES, examplesBuilt } from "./built.js";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const work = join(root, "build/test-skills");

function run(args, cwd = root, env = {}) {
  const r = Bun.spawnSync(["sh", "-c", args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, PATH: `${join(root, "tools/bin")}:${process.env.PATH}`, ...env } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

/** The `pulse` lines of a skill's fenced code blocks, in order. */
function shown(text) {
  const lines = [];
  let inside = false;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t.startsWith("```")) inside = !inside;
    else if (inside && t.startsWith("pulse ")) lines.push(t);
  }
  return lines;
}

afterAll(() => {
  run("for s in explore play extend dbg dbg-b probe delivered base cand; do pulse session stop $s --json; done");
});

describe("the shipped skills", () => {
  const skills = readdirSync(join(root, "skills")).sort();

  test("there are skills, and pulse skills check finds no problem in them", () => {
    expect(skills).toContain("pulse-explore");
    expect(skills).toContain("pulse-play");
    expect(skills).toContain("pulse-extend");
    expect(skills).toContain("pulse-debug");
    expect(skills).toContain("pulse-test");
    expect(skills).toContain("pulse-profile");
    const r = run("pulse skills check --json");
    expect(JSON.parse(r.out).result.problems).toEqual([]);
    expect(r.code).toBe(0);
  });

  for (const name of ["pulse-explore", "pulse-play", "pulse-extend", "pulse-debug", "pulse-test", "pulse-profile"]) {
    const drivesExample = shown(readFileSync(join(root, "skills", name, "SKILL.md"), "utf8")).some((l) => EXAMPLES.some((e) => l.split(" ").includes(e)));
    test.skipIf(drivesExample && !examplesBuilt)(`every command ${name} shows runs and succeeds`, () => {
      const dir = join(work, name);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(join(dir, "artifacts"), { recursive: true });
      mkdirSync(join(dir, "checks"), { recursive: true });
      // The skills name the harbor game by its place in the repository.
      symlinkSync(join(root, "consumers"), join(dir, "consumers"));
      symlinkSync(join(root, "examples"), join(dir, "examples"));
      symlinkSync(join(root, "scenarios"), join(dir, "scenarios"));
      writeFileSync(join(dir, "checks/hold.txt"), "press Right\nstep 30 --role developer\nrelease Right\n");
      writeFileSync(join(dir, "checks/play.json"), JSON.stringify([{ op: "step" }, { op: "assert", path: "paused", equals: true }]));
      const text = readFileSync(join(root, "skills", name, "SKILL.md"), "utf8");
      const lines = shown(text);
      expect(lines.length).toBeGreaterThan(3);
      for (const line of lines) {
        const r = run(line, dir);
        expect([line, r.code, r.err]).toEqual([line, 0, ""]);
      }
    }, 30000);
  }
});

describe("checking and exporting skills", () => {
  test("this repository's AGENTS.md holds the block that pulse onboard ships, and its skills are the shipped ones", () => {
    const r = JSON.parse(run("pulse onboard --dir . --json").out).result;
    expect(r.files.filter((f) => f.action !== "keep")).toEqual([]);
  });

  test("a skill with a command that does not parse, or a wrong name, is reported", () => {
    const dir = join(work, "broken");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "pulse-bad"), { recursive: true });
    writeFileSync(join(dir, "pulse-bad/SKILL.md"), "---\nname: pulse-wrong\ndescription: broken on purpose\n---\n\n```sh\npulse step --tick 3 --json\n```\n");
    const r = run("pulse skills check --json", root, { PULSE_SKILLS_DIR: dir });
    const problems = JSON.parse(r.out).result.problems;
    expect(r.code).toBe(1);
    expect(problems.some((p) => p.includes("--tick"))).toBe(true);
    expect(problems.some((p) => p.includes("pulse-wrong"))).toBe(true);
  });

  test("export shows what it would do, writes only with --apply, and keeps a file someone edited", () => {
    const dest = join(work, "export");
    rmSync(dest, { recursive: true, force: true });
    const preview = JSON.parse(run(`pulse skills export --dest ${dest} --json`).out).result;
    expect(preview.applied).toBe(false);
    expect(preview.files.every((f) => f.action === "create")).toBe(true);
    expect(() => readdirSync(dest)).toThrow();
    expect(run(`pulse skills export --dest ${dest} --apply --json`).code).toBe(0);
    const again = JSON.parse(run(`pulse skills export --dest ${dest} --json`).out).result;
    expect(again.files.every((f) => f.action === "keep")).toBe(true);
    const edited = join(dest, "pulse-play/SKILL.md");
    writeFileSync(edited, readFileSync(edited, "utf8") + "\nOur own note.\n");
    const r = run(`pulse skills export --dest ${dest} --apply --json`);
    expect(r.code).toBe(3);
    expect(JSON.parse(r.out).result.files.find((f) => f.path === edited).action).toBe("conflict");
    expect(readFileSync(edited, "utf8")).toContain("Our own note.");
  });
});
