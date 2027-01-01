import { describe, expect, it } from "vitest";
import { redactUtterance } from "../src/index.ts";

const ZH_PASSWORD = "\u5bc6\u7801";
const FULLWIDTH_COLON = "\uFF1A";
const ZH_IS = "\u662f";
const ZH_AS = "\u4e3a";
const ZH_SECRET = "\u4e2d\u6587 \u7a7a\u683c \u53e3\u4ee4";

describe("utterance redaction", () => {
  it("redacts Chinese labels, fullwidth colons, and quoted multi-word passphrases", () => {
    const samples = [
      `${ZH_PASSWORD}${FULLWIDTH_COLON}mySecret123`,
      `${ZH_PASSWORD} ${FULLWIDTH_COLON} mySecret123`,
      `${ZH_PASSWORD}${ZH_IS} mySecret123`,
      `${ZH_PASSWORD}${ZH_IS}mySecret123`,
      `${ZH_PASSWORD}${ZH_AS}mySecret123`,
      `${ZH_PASSWORD}${FULLWIDTH_COLON}"${ZH_SECRET}"`,
      'password: "correct horse battery staple"',
      'pwd="my secret phrase"',
    ];
    for (const sample of samples) {
      const redacted = redactUtterance(sample);
      expect(redacted.categoriesRedacted, sample).toContain("password");
      expect(redacted.redactedUtterance, sample).not.toContain("mySecret123");
      expect(redacted.redactedUtterance, sample).not.toContain("correct horse");
      expect(redacted.redactedUtterance, sample).not.toContain("battery staple");
      expect(redacted.redactedUtterance, sample).not.toContain("my secret phrase");
      expect(redacted.redactedUtterance, sample).not.toContain(ZH_SECRET);
    }
  });

  it("leaves ordinary password-field prose unchanged", () => {
    expect(redactUtterance("Open the password field").redactedUtterance).toBe("Open the password field");
    expect(redactUtterance("When the user clicks Password").redactedUtterance).toBe(
      "When the user clicks Password",
    );
    expect(redactUtterance("Reset passphrase").redactedUtterance).toBe("Reset passphrase");
  });

  it("redacts passphrase, JSON, escaped-quote, and fullwidth-equals secrets", () => {
    const samples = [
      'passphrase: "correct horse battery staple"',
      "\u53e3\u4ee4\uFF1AmySecret123",
      "\u5bc6\u94a5\uFF1AmySecret123",
      'password="has \\"escaped\\" quotes"',
      '{"password": "json secret value"}',
      "pwd\uFF1DmySecret123",
    ];
    for (const sample of samples) {
      const redacted = redactUtterance(sample);
      expect(redacted.categoriesRedacted, sample).toContain("password");
      expect(redacted.redactedUtterance, sample).not.toContain("correct horse");
      expect(redacted.redactedUtterance, sample).not.toContain("mySecret123");
      expect(redacted.redactedUtterance, sample).not.toContain("escaped");
      expect(redacted.redactedUtterance, sample).not.toContain("json secret value");
    }
  });
});
