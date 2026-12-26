// The safety boundary, read from every package manifest. Only the packages named here may call C (`ffi`), wrap a
// package that does (`allow_ffi`) or hold capabilities; every other package, the engine core, the examples and a
// game's own gameplay, is pure Blood with `caps: []`. Adding a package to a list is a decision for review, not a fix.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");

/** Each example is its own program, whose host package is its root, as harbor.host is harbor's. */
const EXAMPLES = ["triangle", "cube", "scene", "particles", "crates", "blocks", "inventory", "lighting"];
const EXAMPLE_HOSTS = EXAMPLES.map((e) => `${e}.host`);
/** The packages that hold the unsafe code: bgpu and Vulkan, the window, Rapier, browser imports, and program roots. */
const FFI = ["pulse.gpu", "pulse.platform", "pulse.physics", "pulse.wasm", "pulse.cli", "harbor.host", ...EXAMPLE_HOSTS];
/** Safe Blood that links a package above, so it must say so on that dependency. */
const WRAPS_FFI = [...FFI, "pulse.render", "pulse.host"];
/** Packages that reach the system: files, the environment, sockets, processes, the clock. */
const CAPS = ["pulse.gpu", "pulse.platform", "pulse.render", "pulse.host", "pulse.cli", "harbor.host", ...EXAMPLE_HOSTS];

const NATIVE_DEPENDENCIES = {
  "pulse.gpu": ["bgpu", "bgpu_core"],
  "pulse.platform": ["pulse.gpu", "bgpu_window"],
  "pulse.render": ["pulse.gpu"],
  "pulse.host": ["pulse.gpu", "pulse.render", "pulse.physics", "pulse.platform"],
  "pulse.cli": ["pulse.gpu", "pulse.render", "pulse.platform", "pulse.physics", "pulse.host"],
  "pulse.wasm": ["pulse.physics"],
  "harbor.host": ["pulse.host", "pulse.gpu", "pulse.physics", "pulse.platform"],
  ...Object.fromEntries(EXAMPLE_HOSTS.map((name) => [name, ["pulse.host", "pulse.gpu", "pulse.render", "pulse.physics", "pulse.platform"]])),
};

function manifests(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && !["third_party", "build", "node_modules", ".git"].includes(e.name)) out.push(...manifests(join(dir, e.name)));
    else if (e.name === "package.blood") out.push(join(dir, e.name));
  }
  return out;
}

function nativeDependencies(text) {
  return [...text.matchAll(/Dep\s*\{\s*name:\s*"([^"]+)"[^}]*\ballow_(?:ffi:\s*true|callbacks:\s*\[\s*[^\s\]])/g)].map((match) => match[1]);
}

const packages = manifests(root).map((file) => {
  const text = readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
  return {
    file: relative(root, file),
    name: text.match(/name:\s*"([^"]+)"/)[1],
    version: text.match(/version:\s*"([^"]+)"/)?.[1],
    ffi: /\bffi:\s*Ffi\b/.test(text),
    allowFfi: /\ballow_ffi:\s*true\b/.test(text),
    nativeDeps: nativeDependencies(text),
    // The thread pool (`.Scheduler`) reaches no file, socket, process or clock, so it does not count.
    deps: [...text.matchAll(/Dep\s*\{\s*name:\s*"([^"]+)"/g)].map((m) => m[1]),
    caps: ((text.match(/\bcaps:\s*\[([^\]]*)\]/) ?? [])[1] ?? "").split(",").some((c) => c.trim() && c.trim() !== ".Scheduler"),
  };
});

describe("the safety boundary", () => {
  test("every owned package declares the engine version", () => {
    const version = readFileSync(join(root, "pkg/host/registry.blood"), "utf8").match(/pub const VERSION: str = "([^"]+)"/)[1];
    for (const owned of packages) expect(owned.version).toBe(version);
  });

  test("native grants name only the reviewed dependencies", () => {
    const unexpected = [];
    for (const owned of packages) {
      for (const dependency of owned.nativeDeps) {
        if (!(NATIVE_DEPENDENCIES[owned.name] ?? []).includes(dependency)) unexpected.push(`${owned.file}: ${dependency}`);
      }
    }
    expect(unexpected).toEqual([]);
    expect(nativeDependencies('Dep { name: "unreviewed", allow_callbacks: ["callback"] }')).toEqual(["unreviewed"]);
    expect(nativeDependencies('Dep { name: "unreviewed", allow_ffi: true }')).toEqual(["unreviewed"]);
    expect(nativeDependencies('Dep { name: "safe", allow_ffi: false, allow_callbacks: [] }')).toEqual([]);
  });

  test("every package of the engine, the examples and harbor is checked", () => {
    const names = packages.map((p) => p.name);
    for (const n of ["pulse", "pulse.physics", "pulse.host", "pulse.cli", "pulse.wasm", "harbor", "harbor.host", "cube", "inventory"]) expect(names).toContain(n);
  });

  test("only the trusted packages call C, wrap a package that does, or hold capabilities", () => {
    const broken = [];
    for (const p of packages) {
      if (p.ffi && !FFI.includes(p.name)) broken.push(`${p.file}: ${p.name} declares ffi`);
      if (p.allowFfi && !WRAPS_FFI.includes(p.name)) broken.push(`${p.file}: ${p.name} has allow_ffi`);
      if (p.caps && !CAPS.includes(p.name)) broken.push(`${p.file}: ${p.name} has capabilities`);
    }
    expect(broken).toEqual([]);
  });

  test("the engine holds no example: no package under pkg/ depends on one, so the pulse command links none", () => {
    const games = new Set([...EXAMPLES, "harbor"]);
    const broken = [];
    for (const p of packages) {
      if (!p.file.startsWith("pkg/")) continue;
      for (const d of p.deps) if (games.has(d)) broken.push(`${p.file}: ${p.name} depends on ${d}`);
    }
    expect(broken).toEqual([]);
    for (const e of EXAMPLES) expect(packages.find((p) => p.name === e).file).toBe(`examples/${e}/game/package.blood`);
  });

  test("pulse.host and pulse.render call no C themselves", () => {
    for (const n of ["pulse.host", "pulse.render"]) expect(packages.find((p) => p.name === n).ffi).toBe(false);
  });
});
