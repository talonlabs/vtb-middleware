import { describe, expect, it } from "vitest";
import { detectForbiddenPii, redactPasswordSecrets } from "../src/index.ts";

const ZH_PASSWORD = "\u5bc6\u7801";
const FULLWIDTH_COLON = "\uFF1A";
const ZH_IS = "\u662f";
const ZH_AS = "\u4e3a";
const ZH_SECRET = "\u4e2d\u6587 \u7a7a\u683c \u53e3\u4ee4";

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

  it("detects Chinese password labels, fullwidth colons, and quoted multi-word passphrases", () => {
    const secrets = [
      `${ZH_PASSWORD}${FULLWIDTH_COLON}mySecret123`,
      `${ZH_PASSWORD} ${FULLWIDTH_COLON} mySecret123`,
      `${ZH_PASSWORD}${ZH_IS} mySecret123`,
      `${ZH_PASSWORD}${ZH_IS}mySecret123`,
      `${ZH_PASSWORD}${ZH_AS} mySecret123`,
      `${ZH_PASSWORD}${FULLWIDTH_COLON}"${ZH_SECRET}"`,
      'password: "correct horse battery staple"',
      'password="my secret phrase"',
      "password is MySecret!",
    ];
    for (const sample of secrets) {
      expect(detectForbiddenPii(sample), sample).toContain("password");
      const redacted = redactPasswordSecrets(sample);
      expect(redacted, sample).not.toContain("mySecret123");
      expect(redacted, sample).not.toContain("correct horse");
      expect(redacted, sample).not.toContain("battery staple");
      expect(redacted, sample).not.toContain("my secret phrase");
      expect(redacted, sample).not.toContain("MySecret!");
      expect(redacted, sample).not.toContain(ZH_SECRET);
    }
  });

  it("does not treat ordinary password-field prose as a secret assignment", () => {
    expect(detectForbiddenPii("When the user clicks Password")).toEqual([]);
    expect(detectForbiddenPii("Open the password field")).toEqual([]);
    expect(detectForbiddenPii(`${ZH_PASSWORD} field`)).toEqual([]);
    expect(detectForbiddenPii("Reset passphrase")).toEqual([]);
    expect(detectForbiddenPii("\u53e3\u4ee4 field")).toEqual([]);
    expect(detectForbiddenPii("\u5bc6\u94a5 field")).toEqual([]);
    expect(redactPasswordSecrets("Open the password field")).toBe("Open the password field");
  });

  it("redacts passphrase labels, JSON secrets, escaped quotes, and fullwidth equals", () => {
    const samples = [
      'passphrase: "correct horse battery staple"',
      "\u53e3\u4ee4\uFF1AmySecret123",
      "\u5bc6\u94a5\uFF1AmySecret123",
      'password="has \\"escaped\\" quotes"',
      '{"password": "json secret value"}',
      "password\uFF1DmySecret123",
    ];
    for (const sample of samples) {
      expect(detectForbiddenPii(sample), sample).toContain("password");
      const redacted = redactPasswordSecrets(sample);
      expect(redacted, sample).not.toContain("correct horse");
      expect(redacted, sample).not.toContain("battery staple");
      expect(redacted, sample).not.toContain("mySecret123");
      expect(redacted, sample).not.toContain("escaped");
      expect(redacted, sample).not.toContain("json secret value");
    }
  });
});
