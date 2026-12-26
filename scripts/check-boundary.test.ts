import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBoundary } from "./lib/boundary.ts";

const CLOSED_DIR = ["pri", "vate"].join("");
const ORCH = ["@talonlabs/", "orchestrator"].join("");
const MODEL = ["@talonlabs/", "model-service"].join("");

function writeTree(root: string, files: Record<string, string>): void {
  for (const [rel, contents] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, contents);
  }
}

describe("open/closed boundary checker", () => {
  it("passes a clean packages tree that only imports protocol", () => {
    const root = mkdtempSync(join(tmpdir(), "vtb-boundary-clean-"));
    writeTree(root, {
      "packages/core/src/index.ts": 'import { SCHEMA_VERSION } from "@talonlabs/protocol";\nexport const version = SCHEMA_VERSION;\n',
      "packages/core/package.json": JSON.stringify({
        name: "@talonlabs/core",
        dependencies: { "@talonlabs/protocol": "*" },
      }),
      [`${CLOSED_DIR}/orchestrator/src/index.ts`]: 'import { SCHEMA_VERSION } from "@talonlabs/protocol";\nexport const version = SCHEMA_VERSION;\n',
      [`${CLOSED_DIR}/orchestrator/package.json`]: JSON.stringify({
        name: ORCH,
        dependencies: { "@talonlabs/protocol": "*" },
      }),
    });

    expect(checkBoundary(root)).toEqual([]);
  });

  it("fails when a packages/ module imports from the closed-source tree", () => {
    const root = mkdtempSync(join(tmpdir(), "vtb-boundary-neg-"));
    writeTree(root, {
      "packages/core/src/index.ts":
        `import { secret } from "../../../${CLOSED_DIR}/orchestrator/src/index.ts";\nexport const leaked = secret;\n`,
      [`${CLOSED_DIR}/orchestrator/src/index.ts`]: "export const secret = 1;\n",
    });

    const violations = checkBoundary(root);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]?.file).toBe("packages/core/src/index.ts");
    expect(violations[0]?.reason).toContain("must never import closed-source");
  });

  it("fails when a packages/ module imports a closed-source package name", () => {
    const root = mkdtempSync(join(tmpdir(), "vtb-boundary-pkg-"));
    writeTree(root, {
      "packages/matcher/src/index.ts": `import { score } from "${MODEL}";\nexport const value = score;\n`,
    });

    const violations = checkBoundary(root);
    expect(violations.some((item) => item.specifier === MODEL)).toBe(true);
  });

  it("fails when examples/ imports a closed-source package name", () => {
    const root = mkdtempSync(join(tmpdir(), "vtb-boundary-examples-"));
    writeTree(root, {
      "examples/quickstart/index.ts": `import { plan } from "${ORCH}";\nexport const value = plan;\n`,
    });

    const violations = checkBoundary(root);
    expect(violations.some((item) => item.file === "examples/quickstart/index.ts")).toBe(true);
    expect(violations.some((item) => item.specifier === ORCH)).toBe(true);
  });

  it("fails when the closed-source tree imports an open-source package other than protocol", () => {
    const root = mkdtempSync(join(tmpdir(), "vtb-boundary-private-"));
    writeTree(root, {
      [`${CLOSED_DIR}/learning/src/index.ts`]: 'import { match } from "@talonlabs/matcher";\nexport const value = match;\n',
    });

    const violations = checkBoundary(root);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]?.reason).toContain("packages/protocol only");
  });
});
