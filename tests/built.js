// Whether the examples' own binaries are built (`just examples`). CI builds the examples for the web page only, so the
// tests that drive an example natively skip there; `just test-session` builds them first.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
export const EXAMPLES = ["triangle", "cube", "scene", "particles", "crates", "blocks", "inventory", "lighting"];
export const examplesBuilt = EXAMPLES.every((e) => existsSync(join(root, "build/examples", e)));
