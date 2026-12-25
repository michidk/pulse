// The examples are games of their own: each is a binary in build/examples that `pulse` finds through the example's
// pulse-game.json, as it finds harbor. Their manifests must say what their binaries do.
// Run: `just test-session` (needs build/pulse and `just examples`).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const pulseBin = join(root, "tools/bin/pulse");
const EXAMPLES = ["triangle", "cube", "scene", "particles", "crates", "blocks", "inventory"];

function ok(...args) {
  const r = Bun.spawnSync([pulseBin, ...args, "--json"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const text = r.stdout.toString().trim();
  if (r.exitCode !== 0) throw new Error(`pulse ${args.join(" ")} exited ${r.exitCode}: ${text} ${r.stderr}`);
  const json = JSON.parse(text);
  expect(json.status).toBe("ok");
  return json.result;
}

describe("the examples", () => {
  test("pulse finds every example by its manifest, from the root of the checkout", () => {
    const games = ok("games", "list").games;
    for (const e of EXAMPLES) expect(games.find((g) => g.name === e)?.source).toBe(join(root, "examples", e, "pulse-game.json"));
  });

  test("each manifest lists the actions and events its binary has", () => {
    for (const e of EXAMPLES) {
      const manifest = JSON.parse(readFileSync(join(root, "examples", e, "pulse-game.json"), "utf8"));
      expect({ game: e, actions: ok("describe", "actions", "--game", e).actions.map((a) => a.name) }).toEqual({ game: e, actions: manifest.actions });
      expect({ game: e, events: ok("describe", "events", "--game", e).events }).toEqual({ game: e, events: manifest.events });
    }
  });
});
