import { describe, expect, it } from "vitest";
import { detectForbiddenPii } from "../src/index.ts";

describe("forbidden PII detection", () => {
  it("detects hyphenated secret keys, GitHub tokens, and AWS access key IDs", () => {
    expect(detectForbiddenPii("sk-proj-abc12345XYZ")).toContain("token");
    expect(detectForbiddenPii("sk-ant-api03-secret99")).toContain("token");
    expect(detectForbiddenPii("sk-live-51HxxxxYYYY")).toContain("token");
    expect(detectForbiddenPii("ghp_abcdefghijklmnopqrstuv")).toContain("token");
    expect(detectForbiddenPii("gho_abcdefghijklmnopqrstuv")).toContain("token");
    expect(detectForbiddenPii("ghu_abcdefghijklmnopqrstuv")).toContain("token");
    expect(detectForbiddenPii("ghs_abcdefghijklmnopqrstuv")).toContain("token");
    expect(detectForbiddenPii("ghr_abcdefghijklmnopqrstuv")).toContain("token");
    expect(detectForbiddenPii("github_pat_abcdefghijklmnopqrstuv")).toContain("token");
    expect(detectForbiddenPii("AKIAIOSFODNN7EXAMPLE")).toContain("token");
  });
});
