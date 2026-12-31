import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

interface PublicPackage {
  dir: string;
  name: string;
  extraEntries?: string[];
}

interface PackFile {
  path: string;
}

interface PackResult {
  name: string;
  files: PackFile[];
}

const PUBLIC_PACKAGES: PublicPackage[] = [
  { dir: "protocol", name: "@talonlabs/protocol", extraEntries: ["schemas"] },
  { dir: "adapter-spi", name: "@talonlabs/adapter-spi", extraEntries: ["dist/conformance/suite.js", "dist/conformance/suite.d.ts"] },
  { dir: "core", name: "@talonlabs/core" },
  { dir: "matcher", name: "@talonlabs/matcher" },
  { dir: "feedback", name: "@talonlabs/feedback" },
  { dir: "voice-io", name: "@talonlabs/voice-io" },
  { dir: "adapter-playwright", name: "@talonlabs/adapter-playwright" },
  { dir: "adapter-agent-browser", name: "@talonlabs/adapter-agent-browser" },
  { dir: "adapter-cdp", name: "@talonlabs/adapter-cdp" },
  { dir: "sdk", name: "@talonlabs/sdk" },
  {
    dir: "mcp",
    name: "@talonlabs/mcp",
    extraEntries: ["dist/cli.js", "dist/cli.d.ts", "dist/playwright-export-cli.js", "dist/playwright-export-cli.d.ts"],
  },
];

const FORBIDDEN_PATH = /(^|\/)(private|test|tests|coverage|tmp|temp)(\/|$)/i;
const FORBIDDEN_FILE = /(\.test\.|\.spec\.|tsbuildinfo$|\.tmp$|\.temp$)/i;

const root = resolve(process.cwd());
const violations: string[] = [];

function fail(message: string): void {
  violations.push(message);
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

function collectDependencyNames(pkg: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"]) {
    const value = pkg[field];
    if (value && typeof value === "object") {
      names.push(...Object.keys(value as Record<string, string>));
    }
  }
  return names;
}

function auditManifest(entry: PublicPackage): void {
  const manifestPath = join(root, "packages", entry.dir, "package.json");
  const pkg = readJson(manifestPath);
  if (pkg.name !== entry.name) {
    fail(`${entry.name}: package.json name is ${String(pkg.name)}`);
  }
  if (pkg.private === true) {
    fail(`${entry.name}: public packages must not set private: true`);
  }
  if (pkg.version !== "0.3.0") {
    fail(`${entry.name}: version must be 0.3.0, got ${String(pkg.version)}`);
  }
  if (pkg.license !== "MIT") {
    fail(`${entry.name}: license must be MIT`);
  }
  const publishConfig = pkg.publishConfig;
  if (!publishConfig || typeof publishConfig !== "object" || (publishConfig as { access?: unknown }).access !== "public") {
    fail(`${entry.name}: publishConfig.access must be public`);
  }
  if (typeof pkg.description !== "string" || pkg.description.trim().length === 0) {
    fail(`${entry.name}: missing description`);
  }
  if (!Array.isArray(pkg.keywords) || pkg.keywords.length === 0) {
    fail(`${entry.name}: missing keywords`);
  }
  if (!pkg.repository || typeof pkg.repository !== "object") {
    fail(`${entry.name}: missing repository`);
  }
  if (!Array.isArray(pkg.files) || !pkg.files.includes("README.md")) {
    fail(`${entry.name}: files must include README.md`);
  }
  if (entry.extraEntries?.includes("schemas") && (!Array.isArray(pkg.files) || !pkg.files.includes("schemas"))) {
    fail(`${entry.name}: files must include schemas`);
  }
  const dependencies = pkg.dependencies;
  if (dependencies && typeof dependencies === "object") {
    for (const [dep, range] of Object.entries(dependencies as Record<string, string>)) {
      if (dep.startsWith("@talonlabs/") && range !== "^0.3.0") {
        fail(`${entry.name}: dependency ${dep} must use ^0.3.0, got ${range}`);
      }
    }
  }
  if (pkg.types !== "./dist/index.d.ts") {
    fail(`${entry.name}: types must point at ./dist/index.d.ts`);
  }
  if (pkg.main !== "./dist/index.js") {
    fail(`${entry.name}: main must point at ./dist/index.js`);
  }
  if (entry.name === "@talonlabs/mcp") {
    const bin = pkg.bin;
    if (!bin || typeof bin !== "object" || (bin as { "talon-mcp"?: unknown })["talon-mcp"] !== "./dist/cli.js") {
      fail(`${entry.name}: bin.talon-mcp must point at ./dist/cli.js`);
    }
  }
  if (!Array.isArray(pkg.files) || !pkg.files.includes("dist")) {
    fail(`${entry.name}: files must include dist`);
  }
  const exportsField = pkg.exports;
  if (!exportsField || typeof exportsField !== "object") {
    fail(`${entry.name}: missing exports`);
  } else {
    const rootExport = (exportsField as Record<string, unknown>)["."];
    const serialized = JSON.stringify(rootExport ?? exportsField);
    if (!serialized.includes("./dist/index.js") || !serialized.includes("./dist/index.d.ts")) {
      fail(`${entry.name}: exports must expose compiled JS and types`);
    }
    if (serialized.includes("./src/")) {
      fail(`${entry.name}: exports must not point at TypeScript sources`);
    }
  }

  const serializedManifest = JSON.stringify(pkg);
  const closedPath = ["pri", "vate/"].join("");
  if (serializedManifest.includes(closedPath)) {
    fail(`${entry.name}: package.json must not reference ${closedPath}`);
  }
  for (const dep of collectDependencyNames(pkg)) {
    if (dep.startsWith("private") || dep.includes(["pri", "vate/"].join(""))) {
      fail(`${entry.name}: dependency ${dep} references closed-source code`);
    }
  }
}

function packPackage(entry: PublicPackage): PackResult {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--workspace", entry.name], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = JSON.parse(output) as PackResult[] | PackResult;
  return Array.isArray(parsed) ? parsed[0]! : parsed;
}

function auditTarball(entry: PublicPackage, packed: PackResult): void {
  const paths = packed.files.map((file) => file.path);
  const required = ["package.json", "dist/index.js", "dist/index.d.ts", ...(entry.extraEntries ?? [])];
  for (const expected of required) {
    const present = paths.some((path) => path === expected || path.startsWith(`${expected}/`));
    if (!present) {
      fail(`${entry.name}: packed tarball is missing ${expected}`);
    }
  }
  for (const path of paths) {
    if (FORBIDDEN_PATH.test(path) || FORBIDDEN_FILE.test(path)) {
      fail(`${entry.name}: packed tarball contains clutter ${path}`);
    }
    if (path.startsWith("src/")) {
      fail(`${entry.name}: packed tarball contains source file ${path}`);
    }
  }

  const js = join(root, "packages", entry.dir, "dist", "index.js");
  const dts = join(root, "packages", entry.dir, "dist", "index.d.ts");
  if (!existsSync(js) || !existsSync(dts)) {
    fail(`${entry.name}: build did not emit dist/index.js and dist/index.d.ts`);
  }
}

console.log("Building public @talonlabs/* packages...");
execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });

for (const entry of PUBLIC_PACKAGES) {
  const distDir = join(root, "packages", entry.dir, "dist");
  if (!existsSync(distDir)) {
    continue;
  }
  for (const file of readdirSync(distDir)) {
    if (file.endsWith(".tsbuildinfo")) {
      rmSync(join(distDir, file));
    }
  }
}

for (const entry of PUBLIC_PACKAGES) {
  auditManifest(entry);
  const packed = packPackage(entry);
  if (packed.name !== entry.name) {
    fail(`${entry.name}: npm pack reported ${packed.name}`);
  }
  auditTarball(entry, packed);
  console.log(`Packed ${entry.name}: ${packed.files.length} files`);
}

const extractorManifest = readJson(join(root, "packages", "dom-extractor", "package.json"));
if (extractorManifest.private !== true) {
  fail("@talonlabs/dom-extractor must stay private: true");
}

if (violations.length > 0) {
  console.error("Package pack readiness check failed:");
  for (const violation of violations) {
    console.error(`- ${violation}`);
  }
  process.exit(1);
}

console.log("Package pack readiness check passed.");
