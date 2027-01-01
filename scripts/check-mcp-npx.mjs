#!/usr/bin/env node
/**
 * Verify documented @talonlabs/mcp npx commands and run them from a clean
 * directory against the packed tarball.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".git", ".cache"]);
const TEXT_EXTENSIONS = new Set([".md", ".json", ".toml", ".mjs", ".js", ".ts", ".yml", ".yaml"]);
const SKIP_FILES = new Set(["package-lock.json"]);
const BINARY_NAME = /(?:^|[^A-Za-z0-9_-])(talon-mcp|talon-playwright-export)(?:$|[^A-Za-z0-9_-])/;
const BARE_BIN =
  /\bnpx\b(?:\s+(?:-[^\s"'`,\]]+|--[^\s"'`,\]]+))*\s+(talon-mcp|talon-playwright-export)\b/g;
const NPX_PACKAGE_LINE = /\bnpx\b(.*?)(@talonlabs\/mcp(?:@[0-9A-Za-z._-]+)?)/g;
const NPX_COMMAND = /(?:["']command["']|\bcommand)\s*[:=]\s*["']npx["']/g;
const ARGS_ARRAY = /(?:["']args["']|\bargs)\s*[:=]\s*\[([\s\S]*?)\]/;

const REQUIRED_SNIPPETS = [
  {
    file: "README.md",
    snippets: ["npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --demo"],
  },
  {
    file: "packages/mcp/README.md",
    snippets: [
      "npx -y -p @talonlabs/mcp talon-mcp --demo",
      "npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --demo",
      "npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --doctor",
      "npx -y -p @talonlabs/mcp@0.3.0 talon-playwright-export --trace-file session.jsonl --out recorded.spec.ts",
    ],
  },
  {
    file: "examples/mcp-quickstart/README.md",
    snippets: [
      "npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --demo",
      "npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --doctor",
    ],
  },
];

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || SKIP_FILES.has(entry)) {
      continue;
    }
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      walk(full, files);
      continue;
    }
    if (entry.endsWith(".test.ts") || entry.endsWith(".test.mjs") || entry.endsWith(".test.js")) {
      continue;
    }
    if (TEXT_EXTENSIONS.has(extname(entry))) {
      files.push(full);
    }
  }
  return files;
}

function lineNumber(source, index) {
  return source.slice(0, index).split("\n").length;
}

function hasPackageFlag(between) {
  return /(?:^|[\s"'`,\[])(?:-p|--package)(?:$|[\s"'`,\]])/.test(between);
}

function inspectNpxPackageLaunch(between, spec, after, file, line, excerpt) {
  if (!hasPackageFlag(between)) {
    return {
      file,
      line,
      reason: `npx ${spec} must use -p/--package and name the binary`,
      excerpt,
    };
  }
  if (!BINARY_NAME.test(after)) {
    return {
      file,
      line,
      reason: `npx -p ${spec} must name talon-mcp or talon-playwright-export`,
      excerpt,
    };
  }
  return null;
}

export function findBrokenMcpNpxCommands(source, file = "source") {
  const findings = [];

  for (const match of source.matchAll(BARE_BIN)) {
    findings.push({
      file,
      line: lineNumber(source, match.index ?? 0),
      reason: `bare npx ${match[1]} is unsafe in a fresh directory`,
      excerpt: match[0],
    });
  }

  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    for (const match of line.matchAll(NPX_PACKAGE_LINE)) {
      const between = match[1] ?? "";
      const spec = match[2] ?? "";
      const after = line.slice((match.index ?? 0) + match[0].length);
      const finding = inspectNpxPackageLaunch(
        between,
        spec,
        after,
        file,
        index + 1,
        match[0].replace(/\s+/g, " ").trim(),
      );
      if (finding) {
        findings.push(finding);
      }
    }
  }

  for (const match of source.matchAll(NPX_COMMAND)) {
    const start = match.index ?? 0;
    const window = source.slice(start, start + 500);
    const argsMatch = window.match(ARGS_ARRAY);
    if (!argsMatch) {
      continue;
    }
    const argsText = argsMatch[1] ?? "";
    const specMatch = argsText.match(/@talonlabs\/mcp(?:@[0-9A-Za-z._-]+)?/);
    if (!specMatch) {
      continue;
    }
    const spec = specMatch[0];
    const specIndex = specMatch.index ?? 0;
    const finding = inspectNpxPackageLaunch(
      argsText.slice(0, specIndex),
      spec,
      argsText.slice(specIndex + spec.length),
      file,
      lineNumber(source, start),
      argsText.replace(/\s+/g, " ").trim(),
    );
    if (finding) {
      findings.push(finding);
    }
  }

  return findings;
}

export function scanRepositoryDocs(repoRoot = root) {
  const findings = [];
  for (const file of walk(repoRoot)) {
    const rel = relative(repoRoot, file).split(sep).join("/");
    const source = readFileSync(file, "utf8");
    findings.push(...findBrokenMcpNpxCommands(source, rel));
  }

  for (const required of REQUIRED_SNIPPETS) {
    const path = join(repoRoot, required.file);
    if (!existsSync(path)) {
      findings.push({
        file: required.file,
        line: 1,
        reason: "required documentation file is missing",
        excerpt: required.file,
      });
      continue;
    }
    const source = readFileSync(path, "utf8");
    for (const snippet of required.snippets) {
      if (!source.includes(snippet)) {
        findings.push({
          file: required.file,
          line: 1,
          reason: `missing documented command: ${snippet}`,
          excerpt: snippet,
        });
      }
    }
  }

  return findings;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
  });
}

function fail(message) {
  throw new Error(message);
}

function packMcpTarball(tarballDir) {
  const output = run("npm", [
    "pack",
    "--json",
    "--workspace",
    "@talonlabs/mcp",
    "--pack-destination",
    tarballDir,
  ]);
  const parsed = JSON.parse(output);
  const result = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!result?.filename) {
    fail("npm pack did not report a filename for @talonlabs/mcp");
  }
  const tarballPath = join(tarballDir, result.filename);
  if (!existsSync(tarballPath)) {
    fail(`Missing packed tarball ${tarballPath}`);
  }
  return tarballPath;
}

function runNpx(cleanDir, args) {
  const result = spawnSync("npx", ["-y", ...args], {
    cwd: cleanDir,
    encoding: "utf8",
    env: {
      ...process.env,
      npm_config_yes: "true",
    },
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status !== 0) {
    fail(`npx -y ${args.join(" ")} failed with status ${result.status}:\n${output}`);
  }
  return output;
}

export function runPackedNpxSmoke(repoRoot = root) {
  const workDir = mkdtempSync(join(tmpdir(), "vtb-mcp-npx-"));
  const tarballDir = join(workDir, "tarballs");
  const cleanDir = join(workDir, "clean");
  try {
    mkdirSync(tarballDir, { recursive: true });
    mkdirSync(cleanDir, { recursive: true });
    console.log("Building public @talonlabs/* packages...");
    run("npm", ["run", "build"], { cwd: repoRoot, stdio: "inherit" });
    const tarballPath = packMcpTarball(tarballDir);
    console.log(`Packed @talonlabs/mcp -> ${tarballPath}`);

    const doctor = runNpx(cleanDir, ["-p", tarballPath, "talon-mcp", "--doctor"]);
    if (!doctor.includes("talon-mcp doctor")) {
      fail(`packed talon-mcp --doctor did not print diagnostics:\n${doctor}`);
    }
    console.log("npx -y -p <tarball> talon-mcp --doctor");
    process.stdout.write(doctor.endsWith("\n") ? doctor : `${doctor}\n`);

    const helpCombined = runNpx(cleanDir, ["-p", tarballPath, "talon-playwright-export", "--help"]);
    if (!helpCombined.includes("--trace-file")) {
      fail(`packed talon-playwright-export --help did not print usage:\n${helpCombined}`);
    }
    console.log("npx -y -p <tarball> talon-playwright-export --help");
    process.stdout.write(helpCombined.endsWith("\n") ? helpCombined : `${helpCombined}\n`);

    const traceFile = join(cleanDir, "session.jsonl");
    const outFile = join(cleanDir, "recorded.spec.ts");
    writeFileSync(
      traceFile,
      `${JSON.stringify({
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        status: "executed",
        utterance: "click Continue",
      })}\n`,
      "utf8",
    );
    runNpx(cleanDir, [
      "-p",
      tarballPath,
      "talon-playwright-export",
      "--trace-file",
      traceFile,
      "--out",
      outFile,
    ]);
    if (!existsSync(outFile)) {
      fail("packed talon-playwright-export did not write recorded.spec.ts");
    }
    const spec = readFileSync(outFile, "utf8");
    if (!spec.includes('await page.getByRole("button", { name: "Continue" }).click();')) {
      fail(`packed talon-playwright-export wrote an unexpected spec:\n${spec}`);
    }
    console.log(
      "npx -y -p <tarball> talon-playwright-export --trace-file session.jsonl --out recorded.spec.ts",
    );
    console.log("Packed MCP npx smoke check passed.");
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function main() {
  const findings = scanRepositoryDocs(root);
  if (findings.length > 0) {
    console.error("Documented MCP npx commands are broken:");
    for (const finding of findings) {
      console.error(`- ${finding.file}:${finding.line}: ${finding.reason}`);
      console.error(`  ${finding.excerpt}`);
    }
    process.exit(1);
  }
  console.log("Documented MCP npx commands use the multi-bin form.");
  runPackedNpxSmoke(root);
}

const isDirectRun =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`MCP npx check failed: ${message}`);
    if (error && typeof error === "object" && "stderr" in error && error.stderr) {
      console.error(String(error.stderr));
    }
    process.exit(1);
  }
}
