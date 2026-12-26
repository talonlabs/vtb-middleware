import { execFileSync } from "node:child_process";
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
import { dirname, join, resolve, sep } from "node:path";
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
];

const THIRD_PARTY_PACKAGES = ["zod", "zod-to-json-schema"];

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
  return { name, path: tarballPath };
}

function packInstalledDirectory(name) {
  const source = join(root, "node_modules", name);
  if (!existsSync(source)) {
    fail(`Missing installed third-party dependency ${name}`);
  }
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  const staging = join(workDir, "vendor", name);
  mkdirSync(join(staging, "package"), { recursive: true });
  cpSync(source, join(staging, "package"), { recursive: true });
  const filename = `${name}-${manifest.version}.tgz`;
  const tarballPath = join(tarballDir, filename);
  run("tar", ["-czf", tarballPath, "-C", staging, "package"]);
  console.log(`Packed ${name} -> ${filename}`);
  return { name, path: tarballPath };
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

  const packed = [];
  for (const name of PUBLIC_PACKAGES) {
    packed.push(packLocal(name, ["--workspace", name]));
  }
  for (const name of THIRD_PARTY_PACKAGES) {
    packed.push(packInstalledDirectory(name));
  }

  const expectedPublic = PUBLIC_PACKAGES.map((name) => packFilename(name, "0.1.0"));
  const actualPublic = readdirSync(tarballDir)
    .filter((file) => file.startsWith("talonlabs-") && file.endsWith(".tgz"))
    .sort();
  if (JSON.stringify(actualPublic) !== JSON.stringify([...expectedPublic].sort())) {
    fail(`Unexpected tarball set: ${actualPublic.join(", ")}`);
  }

  const dependencies = {};
  for (const entry of packed) {
    dependencies[entry.name] = `file:${entry.path}`;
  }

  writeFileSync(
    join(consumerDir, "package.json"),
    `${JSON.stringify(
      {
        name: "vtb-install-smoke-consumer",
        version: "0.0.0",
        private: true,
        type: "module",
        dependencies,
      },
      null,
      2,
    )}\n`,
  );
  copyFileSync(join(root, "scripts", "install-smoke-consumer.mjs"), join(consumerDir, "consumer.mjs"));

  console.log("Installing packed tarballs into an isolated consumer...");
  run("npm", ["install", "--offline", "--no-audit", "--no-fund"], {
    cwd: consumerDir,
    stdio: "inherit",
  });

  for (const name of PUBLIC_PACKAGES) {
    const installed = join(consumerDir, "node_modules", ...name.split("/"));
    if (!existsSync(installed)) {
      fail(`Isolated consumer is missing ${name}`);
    }
    assertOutsideMonorepo(installed, name);
    const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
    if (manifest.version !== "0.1.0") {
      fail(`${name} installed version ${manifest.version}`);
    }
  }

  const sdkLink = realpathSync(join(consumerDir, "node_modules", "@talonlabs", "sdk"));
  if (sdkLink.includes(`${sep}packages${sep}`)) {
    fail(`@talonlabs/sdk resolved through a workspace path: ${sdkLink}`);
  }

  console.log("Running plain Node ESM consumer...");
  run(process.execPath, ["consumer.mjs"], { cwd: consumerDir, stdio: "inherit" });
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
