import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC_PACKAGES = [
  "@talonlabs/protocol",
  "@talonlabs/adapter-spi",
  "@talonlabs/core",
  "@talonlabs/matcher",
  "@talonlabs/feedback",
  "@talonlabs/voice-io",
  "@talonlabs/adapter-playwright",
  "@talonlabs/adapter-agent-browser",
  "@talonlabs/adapter-cdp",
  "@talonlabs/sdk",
  "@talonlabs/mcp",
];

const CONSUMER_PACKAGES = ["@modelcontextprotocol/sdk"];

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workDir = mkdtempSync(join(tmpdir(), "vtb-install-smoke-"));
const tarballDir = join(workDir, "tarballs");
const consumerDir = join(workDir, "consumer");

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

function packFilename(name, version) {
  return `${name.replace("@", "").replace("/", "-")}-${version}.tgz`;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function fileIntegrity(path) {
  return `sha512-${createHash("sha512").update(readFileSync(path)).digest("base64")}`;
}

function packLocal(name, packArgs) {
  const output = run("npm", ["pack", "--json", ...packArgs, "--pack-destination", tarballDir]);
  const parsed = JSON.parse(output);
  const result = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!result?.filename) {
    fail(`npm pack did not report a filename for ${name}`);
  }
  const tarballPath = join(tarballDir, result.filename);
  if (!existsSync(tarballPath)) {
    fail(`Missing packed tarball ${tarballPath}`);
  }
  console.log(`Packed ${name} -> ${result.filename}`);
  return {
    name,
    version: result.version,
    path: tarballPath,
    integrity: result.integrity ?? fileIntegrity(tarballPath),
  };
}

function workspacePackageDir(name) {
  if (!name.startsWith("@talonlabs/")) {
    return null;
  }
  const dir = join(root, "packages", name.slice("@talonlabs/".length));
  return existsSync(join(dir, "package.json")) ? dir : null;
}

function resolveInstalledDependency(fromDir, name) {
  const workspaceDir = workspacePackageDir(name);
  if (workspaceDir) {
    return workspaceDir;
  }
  let dir = fromDir;
  while (true) {
    const candidate = join(dir, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) {
      return candidate;
    }
    if (dir === root) {
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  const hoisted = join(root, "node_modules", ...name.split("/"));
  if (existsSync(join(hoisted, "package.json"))) {
    return hoisted;
  }
  fail(`Missing installed dependency ${name} from ${fromDir}`);
}

function productionDependencyNames(manifest) {
  const names = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  for (const [peer, range] of Object.entries(manifest.peerDependencies ?? {})) {
    const optional = manifest.peerDependenciesMeta?.[peer]?.optional === true;
    if (!optional && range) {
      names.add(peer);
    }
  }
  return [...names];
}

function packInstalledDirectory(sourceDir) {
  const manifest = readJson(join(sourceDir, "package.json"));
  const staging = join(workDir, "vendor", `${manifest.name.replace("/", "-")}-${manifest.version}`);
  mkdirSync(join(staging, "package"), { recursive: true });
  cpSync(sourceDir, join(staging, "package"), {
    recursive: true,
    filter: (src) => {
      const rel = relative(sourceDir, src);
      return rel === "" || !rel.split(sep).includes("node_modules");
    },
  });
  const filename = packFilename(manifest.name, manifest.version);
  const tarballPath = join(tarballDir, filename);
  run("tar", ["-czf", tarballPath, "-C", staging, "package"]);
  console.log(`Packed ${manifest.name}@${manifest.version} -> ${filename}`);
  return {
    name: manifest.name,
    version: manifest.version,
    path: tarballPath,
    integrity: fileIntegrity(tarballPath),
  };
}

function collectInstallTree() {
  const packedByKey = new Map();
  const packedByDir = new Map();
  const lockPackages = {};
  const hoistedVersions = new Map();

  function packDirectory(sourceDir) {
    const realDir = realpathSync(sourceDir);
    const existing = packedByDir.get(realDir);
    if (existing) {
      return existing;
    }
    const manifest = readJson(join(realDir, "package.json"));
    const key = `${manifest.name}@${manifest.version}`;
    let packed = packedByKey.get(key);
    if (!packed) {
      packed = PUBLIC_PACKAGES.includes(manifest.name)
        ? packLocal(manifest.name, ["--workspace", manifest.name])
        : packInstalledDirectory(realDir);
      packed.manifest = manifest;
      packedByKey.set(key, packed);
    }
    packedByDir.set(realDir, packed);
    return packed;
  }

  function visit(sourceDir, parentLockPath) {
    const packed = packDirectory(sourceDir);
    const manifest = packed.manifest ?? readJson(join(sourceDir, "package.json"));
    packed.manifest = manifest;

    let installPath;
    if (!parentLockPath) {
      installPath = `node_modules/${manifest.name}`;
      hoistedVersions.set(manifest.name, manifest.version);
    } else if (!hoistedVersions.has(manifest.name) || hoistedVersions.get(manifest.name) === manifest.version) {
      hoistedVersions.set(manifest.name, manifest.version);
      installPath = `node_modules/${manifest.name}`;
    } else {
      installPath = `${parentLockPath}/node_modules/${manifest.name}`;
    }

    if (!lockPackages[installPath]) {
      lockPackages[installPath] = {
        version: manifest.version,
        resolved: `file:${packed.path}`,
        integrity: packed.integrity,
        ...(manifest.dependencies ? { dependencies: manifest.dependencies } : {}),
        ...(manifest.optionalDependencies ? { optionalDependencies: manifest.optionalDependencies } : {}),
        ...(manifest.peerDependencies ? { peerDependencies: manifest.peerDependencies } : {}),
        ...(manifest.peerDependenciesMeta ? { peerDependenciesMeta: manifest.peerDependenciesMeta } : {}),
        ...(manifest.engines ? { engines: manifest.engines } : {}),
        ...(manifest.license ? { license: manifest.license } : {}),
        ...(manifest.bin ? { bin: manifest.bin } : {}),
      };
    }

    for (const dep of productionDependencyNames(manifest)) {
      if (manifest.optionalDependencies?.[dep]) {
        try {
          resolveInstalledDependency(sourceDir, dep);
        } catch {
          continue;
        }
      }
      visit(resolveInstalledDependency(sourceDir, dep), installPath);
    }
  }

  const topLevel = {};
  for (const name of [...PUBLIC_PACKAGES, ...CONSUMER_PACKAGES]) {
    const sourceDir = workspacePackageDir(name) ?? resolveInstalledDependency(root, name);
    const packed = packDirectory(sourceDir);
    topLevel[name] = `file:${packed.path}`;
    visit(sourceDir, "");
  }

  return { topLevel, lockPackages, packed: [...packedByKey.values()] };
}

function assertOutsideMonorepo(resolvedPath, label) {
  const normalizedRoot = realpathSync(root);
  const normalizedPath = realpathSync(resolvedPath);
  if (normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}${sep}`)) {
    fail(`${label} resolved inside the monorepo at ${normalizedPath}`);
  }
}

let exitCode = 0;

try {
  mkdirSync(tarballDir, { recursive: true });
  mkdirSync(consumerDir, { recursive: true });

  console.log("Building public @talonlabs/* packages...");
  run("npm", ["run", "build"], { stdio: "inherit" });

  const tree = collectInstallTree();

  const expectedPublic = PUBLIC_PACKAGES.map((name) => packFilename(name, "0.3.0"));
  const actualPublic = readdirSync(tarballDir)
    .filter((file) => file.startsWith("talonlabs-") && file.endsWith(".tgz"))
    .sort();
  if (JSON.stringify(actualPublic) !== JSON.stringify([...expectedPublic].sort())) {
    fail(`Unexpected tarball set: ${actualPublic.join(", ")}`);
  }

  writeFileSync(
    join(consumerDir, "package.json"),
    `${JSON.stringify(
      {
        name: "vtb-install-smoke-consumer",
        version: "0.0.0",
        private: true,
        type: "module",
        dependencies: tree.topLevel,
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    join(consumerDir, "package-lock.json"),
    `${JSON.stringify(
      {
        name: "vtb-install-smoke-consumer",
        version: "0.0.0",
        lockfileVersion: 3,
        requires: true,
        packages: {
          "": {
            name: "vtb-install-smoke-consumer",
            version: "0.0.0",
            dependencies: tree.topLevel,
          },
          ...tree.lockPackages,
        },
      },
      null,
      2,
    )}\n`,
  );
  copyFileSync(join(root, "scripts", "install-smoke-consumer.mjs"), join(consumerDir, "consumer.mjs"));
  copyFileSync(join(root, "scripts", "install-smoke-mcp.mjs"), join(consumerDir, "mcp-consumer.mjs"));
  copyFileSync(join(root, "scripts", "install-smoke-mcp-tee.mjs"), join(consumerDir, "mcp-tee.mjs"));

  console.log("Installing packed tarballs into an isolated consumer...");
  run("npm", ["ci", "--offline", "--no-audit", "--no-fund"], {
    cwd: consumerDir,
    stdio: "inherit",
  });

  for (const name of PUBLIC_PACKAGES) {
    const installed = join(consumerDir, "node_modules", ...name.split("/"));
    if (!existsSync(installed)) {
      fail(`Isolated consumer is missing ${name}`);
    }
    assertOutsideMonorepo(installed, name);
    const manifest = readJson(join(installed, "package.json"));
    if (manifest.version !== "0.3.0") {
      fail(`${name} installed version ${manifest.version}`);
    }
  }

  const sdkLink = realpathSync(join(consumerDir, "node_modules", "@talonlabs", "sdk"));
  if (sdkLink.includes(`${sep}packages${sep}`)) {
    fail(`@talonlabs/sdk resolved through a workspace path: ${sdkLink}`);
  }
  const mcpLink = realpathSync(join(consumerDir, "node_modules", "@talonlabs", "mcp"));
  if (mcpLink.includes(`${sep}packages${sep}`)) {
    fail(`@talonlabs/mcp resolved through a workspace path: ${mcpLink}`);
  }

  const talonMcpBin = join(consumerDir, "node_modules", ".bin", "talon-mcp");
  const talonMcpCli = join(consumerDir, "node_modules", "@talonlabs", "mcp", "dist", "cli.js");
  if (!existsSync(talonMcpBin) && !existsSync(talonMcpCli)) {
    fail("Isolated consumer is missing the talon-mcp binary");
  }
  if (!existsSync(talonMcpBin)) {
    fail("Isolated consumer is missing the talon-mcp bin link");
  }

  console.log("Running plain Node ESM consumer...");
  run(process.execPath, ["consumer.mjs"], { cwd: consumerDir, stdio: "inherit" });
  console.log("Running isolated talon-mcp stdio consumer...");
  run(process.execPath, ["mcp-consumer.mjs"], { cwd: consumerDir, stdio: "inherit" });
  console.log("Install smoke check passed.");
} catch (error) {
  exitCode = 1;
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Install smoke check failed: ${message}`);
  if (error && typeof error === "object" && "stderr" in error && error.stderr) {
    console.error(String(error.stderr));
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}

process.exit(exitCode);
