import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".git", ".cache"]);
const ALLOWED_PREFIXES = [
  "packages/protocol/test/fixtures/",
];
const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".yml",
  ".yaml",
]);

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) {
      continue;
    }
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      walk(full, files);
      continue;
    }
    const ext = entry.slice(entry.lastIndexOf("."));
    if (TEXT_EXTENSIONS.has(ext)) {
      files.push(full);
    }
  }
  return files;
}

const root = resolve(process.cwd());
const violations: string[] = [];

for (const file of walk(root)) {
  const rel = relative(root, file).split(sep).join("/");
  if (ALLOWED_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
    continue;
  }
  const source = readFileSync(file, "utf8");
  if (CJK.test(source)) {
    violations.push(rel);
  }
}

if (violations.length > 0) {
  console.error("Chinese text is only allowed in dedicated bilingual test fixtures:");
  for (const file of violations) {
    console.error(`- ${file}`);
  }
  process.exit(1);
}

console.log("Language policy check passed.");
