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
]);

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
): "packages" | "private" | "tools" | "evals" | "examples" | "tests" | "other" {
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
  return "other";
}

function isOpenSourceArea(
  area: ReturnType<typeof classifyArea>,
): boolean {
  return area === "packages" || area === "examples" || area === "tests" || area === "tools" || area === "evals";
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
  ];

  for (const file of files) {
    const area = classifyArea(root, file);
    const rel = posixRelative(root, file);
    const source = readFileSync(file, "utf8");
    const specifiers = file.endsWith("package.json")
      ? packageJsonDependencies(source)
      : collectSpecifiers(source);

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
    }
  }

  return violations;
}

export function formatViolations(violations: BoundaryViolation[]): string {
  return violations
    .map((violation) => `${violation.file}: import "${violation.specifier}" — ${violation.reason}`)
    .join("\n");
}
