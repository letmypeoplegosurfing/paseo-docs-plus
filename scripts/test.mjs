// Bundles the tests and runs them. Usage: node scripts/test.mjs [name...]
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const root = new URL("..", import.meta.url).pathname;
const names = process.argv.slice(2);
const files = readdirSync(join(root, "test")).filter(
  (file) => file.endsWith(".test.ts") && (!names.length || names.some((name) => file.includes(name))),
);
const outdir = mkdtempSync(join(tmpdir(), "docs-plus-test-"));
try {
  await build({
    entryPoints: files.map((file) => join(root, "test", file)),
    bundle: true,
    platform: "node",
    format: "esm",
    outdir,
    outExtension: { ".js": ".mjs" },
    banner: { js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);' },
    logLevel: "error",
  });
  const { status } = spawnSync(
    process.execPath,
    ["--test", ...files.map((file) => join(outdir, file.replace(/\.ts$/, ".mjs")))],
    { stdio: "inherit", env: { ...process.env, DOCS_PLUS_ROOT: root } },
  );
  process.exitCode = status ?? 1;
} finally {
  rmSync(outdir, { recursive: true, force: true });
}
