// Builds all packs again from the installed packages and compares them with the stored files and
// with the list of sources. Run it after `npm ci`. It writes nothing.
import { manifest } from "./manifest.mjs";
import { buildPacks, differences, MANIFEST, stored, unknownFiles } from "./packs.mjs";

const packs = await buildPacks();
let failures = 0;
function report(name, problems, detail = "") {
  if (problems.length) failures += 1;
  console.log(`${problems.length ? "DIFFERENT" : "same     "} ${name}${problems.length ? "" : detail}`);
  for (const problem of problems) console.log(`  ${problem}`);
}

for (const pack of packs) {
  const { length } = Object.keys(pack.entries);
  report(pack.file, differences(pack), pack.format === "file" ? "" : ` (${length} ${length === 1 ? "entry" : "entries"})`);
}

const listed = stored(MANIFEST)?.toString().split("\n") ?? [];
const expected = manifest(packs).split("\n");
const lines = Array.from({ length: Math.max(listed.length, expected.length) }, (_, index) => index)
  .filter((index) => listed[index] !== expected[index])
  .map((index) => `Line ${index + 1}\n    stored:   ${listed[index] ?? "(none)"}\n    expected: ${expected[index] ?? "(none)"}`);
report(MANIFEST, lines.length > 5 ? [...lines.slice(0, 5), `and ${lines.length - 5} more lines`] : lines);
for (const file of unknownFiles(packs)) report(file, ["No script makes this file"]);

if (failures) {
  console.log(`\n${failures} ${failures === 1 ? "file differs" : "files differ"}. If you changed code or packages, run npm run vendor.`);
  process.exitCode = 1;
} else {
  console.log(`\nAll ${packs.length} packed files have the content that the scripts build from the installed packages.`);
}
