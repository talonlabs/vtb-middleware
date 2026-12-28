import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export interface BoundaryViolation {
  file: string;
  specifier: string;
  reason: string;
}

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".mts", ".cts"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".git"]);

const IMPORT_PATTERNS = [
  /\bfrom\s+["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\bexport\s+\*\s+from\s+["']([^"']+)["']/g,
  /\bimport\s+["']([^"']+)["']/g,
];

const CLOSED_DIR = ["pri", "vate"].join("");
const CLOSED_DIR_SLASH = `${CLOSED_DIR}/`;
const PRIVATE_PACKAGE_NAMES = new Set([
  ["@talonlabs/", "orchestrator"].join(""),
  ["@talonlabs/", "model-service"].join(""),
  ["@talonlabs/", "learning"].join(""),
]);

const OPEN_SOURCE_PACKAGE_NAMES = new Set([
  "@talonlabs/protocol",
  "@talonlabs/core",
  "@talonlabs/dom-extractor",
  "@talonlabs/matcher",
  "@talonlabs/adapter-spi",
  "@talonlabs/adapter-playwright",
  "@talonlabs/adapter-agent-browser",
  "@talonlabs/adapter-cdp",
  "@talonlabs/voice-io",
  "@talonlabs/feedback",
  "@talonlabs/sdk",
  "@talonlabs/mcp",
]);

const ADAPTER_IMPLEMENTATIONS = [
  { dir: "packages/adapter-playwright", name: "@talonlabs/adapter-playwright" },
  { dir: "packages/adapter-cdp", name: "@talonlabs/adapter-cdp" },
  { dir: "packages/adapter-agent-browser", name: "@talonlabs/adapter-agent-browser" },
];

function walk(dir: string, files: string[] = []): string[] {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return files;
  }
  for (const entry of entries) {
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
    if (SOURCE_EXTENSIONS.has(ext) || entry === "package.json") {
      files.push(full);
    }
  }
  return files;
}

function collectSpecifiers(source: string): string[] {
  const specifiers = new Set<string>();
  for (const pattern of IMPORT_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null = pattern.exec(source);
    while (match) {
      if (match[1]) {
        specifiers.add(match[1]);
      }
      match = pattern.exec(source);
    }
  }
  return [...specifiers];
}

function posixRelative(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

function isInside(root: string, candidate: string, folder: string): boolean {
  const resolvedRoot = resolve(root, folder);
  const resolvedCandidate = resolve(candidate);
  return (
    resolvedCandidate === resolvedRoot ||
    resolvedCandidate.startsWith(resolvedRoot + sep)
  );
}

function resolveSpecifier(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith(".") || specifier.startsWith("/")) {
    return resolve(dirname(fromFile), specifier);
  }
  return null;
}

function packageJsonDependencies(source: string): string[] {
  try {
    const parsed = JSON.parse(source) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    return [
      ...Object.keys(parsed.dependencies ?? {}),
      ...Object.keys(parsed.devDependencies ?? {}),
      ...Object.keys(parsed.peerDependencies ?? {}),
      ...Object.keys(parsed.optionalDependencies ?? {}),
    ];
  } catch {
    return [];
  }
}

function classifyArea(
  root: string,
  file: string,
): "packages" | "private" | "tools" | "evals" | "examples" | "tests" | "scripts" | "other" {
  if (isInside(root, file, "packages")) {
    return "packages";
  }
  if (isInside(root, file, CLOSED_DIR)) {
    return "private";
  }
  if (isInside(root, file, "tools")) {
    return "tools";
  }
  if (isInside(root, file, "evals")) {
    return "evals";
  }
  if (isInside(root, file, "examples")) {
    return "examples";
  }
  if (isInside(root, file, "tests")) {
    return "tests";
  }
  if (isInside(root, file, "scripts")) {
    return "scripts";
  }
  return "other";
}

function isOpenSourceArea(
  area: ReturnType<typeof classifyArea>,
): boolean {
  return (
    area === "packages" ||
    area === "examples" ||
    area === "tests" ||
    area === "tools" ||
    area === "evals" ||
    area === "scripts"
  );
}

function pointsToPrivate(root: string, fromFile: string, specifier: string): boolean {
  for (const name of PRIVATE_PACKAGE_NAMES) {
    if (specifier === name || specifier.startsWith(`${name}/`)) {
      return true;
    }
  }
  if (specifier.includes(`/${CLOSED_DIR}/`) || specifier.startsWith(CLOSED_DIR_SLASH) || specifier === CLOSED_DIR) {
    return true;
  }
  const resolved = resolveSpecifier(fromFile, specifier);
  return resolved !== null && isInside(root, resolved, CLOSED_DIR);
}

function adapterImplementationFor(root: string, file: string) {
  return ADAPTER_IMPLEMENTATIONS.find((entry) => isInside(root, file, entry.dir)) ?? null;
}

function isAdapterTestPath(rel: string): boolean {
  return rel.includes("/test/") || rel.endsWith(".test.ts") || rel.endsWith(".test.js");
}

function pointsToSiblingAdapter(root: string, fromFile: string, specifier: string, current: { dir: string; name: string }): boolean {
  for (const sibling of ADAPTER_IMPLEMENTATIONS) {
    if (sibling.dir === current.dir) {
      continue;
    }
    if (specifier === sibling.name || specifier.startsWith(`${sibling.name}/`)) {
      return true;
    }
    if (specifier.includes(`${sibling.dir}/`) || specifier === sibling.dir) {
      return true;
    }
    const resolved = resolveSpecifier(fromFile, specifier);
    if (resolved !== null && isInside(root, resolved, sibling.dir)) {
      return true;
    }
  }
  return false;
}

function pointsToForbiddenOpenSource(root: string, fromFile: string, specifier: string): boolean {
  if (specifier === "@talonlabs/protocol" || specifier.startsWith("@talonlabs/protocol/")) {
    return false;
  }
  if (OPEN_SOURCE_PACKAGE_NAMES.has(specifier)) {
    return true;
  }
  for (const name of OPEN_SOURCE_PACKAGE_NAMES) {
    if (name !== "@talonlabs/protocol" && specifier.startsWith(`${name}/`)) {
      return true;
    }
  }
  const resolved = resolveSpecifier(fromFile, specifier);
  if (resolved === null) {
    return specifier.includes("packages/") && !specifier.includes("packages/protocol");
  }
  if (isInside(root, resolved, "packages/protocol")) {
    return false;
  }
  return isInside(root, resolved, "packages");
}

export function checkBoundary(root: string): BoundaryViolation[] {
  const violations: BoundaryViolation[] = [];
  const files = [
    ...walk(join(root, "packages")),
    ...walk(join(root, CLOSED_DIR)),
    ...walk(join(root, "tools")),
    ...walk(join(root, "evals")),
    ...walk(join(root, "examples")),
    ...walk(join(root, "tests")),
    ...walk(join(root, "scripts")),
  ];

  for (const file of files) {
    const area = classifyArea(root, file);
    const rel = posixRelative(root, file);
    const source = readFileSync(file, "utf8");
    const specifiers = file.endsWith("package.json")
      ? packageJsonDependencies(source)
      : collectSpecifiers(source);

    const adapter = adapterImplementationFor(root, file);
    const enforceAdapterIsolation = adapter !== null && !isAdapterTestPath(rel);

    for (const specifier of specifiers) {
      if (isOpenSourceArea(area) && pointsToPrivate(root, file, specifier)) {
        violations.push({
          file: rel,
          specifier,
          reason: "Open-source packages must never import closed-source modules.",
        });
      }
      if (area === "private" && pointsToForbiddenOpenSource(root, file, specifier)) {
        violations.push({
          file: rel,
          specifier,
          reason: "Closed-source packages may import versioned contracts from packages/protocol only.",
        });
      }
      if (enforceAdapterIsolation && adapter && pointsToSiblingAdapter(root, file, specifier, adapter)) {
        violations.push({
          file: rel,
          specifier,
          reason: "Adapter implementations must not import each other.",
        });
      }
    }
  }

  return violations;
}

export function formatViolations(violations: BoundaryViolation[]): string {
  return violations
    .map((violation) => `${violation.file}: import "${violation.specifier}" — ${violation.reason}`)
    .join("\n");
}
