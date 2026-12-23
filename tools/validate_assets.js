// Checks the GLB fixtures with the Khronos glTF Validator: `bun tools/validate_assets.js assets/demo.glb ...`.
// Bun fetches the validator on first use, so this needs the network once. Exit code 1 if any file has an error.
import validator from "gltf-validator@2.0.0-dev.3.10";
import { readFileSync } from "node:fs";

let failed = false;
for (const path of process.argv.slice(2)) {
  const report = await validator.validateBytes(new Uint8Array(readFileSync(path)), { uri: path });
  const { numErrors, numWarnings, numInfos, numHints, messages } = report.issues;
  console.log(`${path}: ${numErrors} errors, ${numWarnings} warnings, ${numInfos} infos, ${numHints} hints (validator ${report.validatorVersion})`);
  for (const m of messages) console.log(`  ${["error", "warning", "info", "hint"][m.severity]} ${m.code} ${m.pointer ?? ""}: ${m.message}`);
  if (numErrors > 0) failed = true;
}
process.exit(failed ? 1 : 0);
