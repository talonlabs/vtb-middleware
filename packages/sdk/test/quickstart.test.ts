import { describe, expect, it } from "vitest";
import { runQuickstart } from "../../../examples/quickstart/index.ts";

describe("examples/quickstart", () => {
  it("runs the mock adapter path out of the box", async () => {
    const result = await runQuickstart("mock");
    expect(result.adapterId).toBe("mock");
    expect(result.englishClick).toBe("completed");
    expect(result.chineseClick).toBe("completed");
    expect(result.mixedType).toBe("completed");
    expect(result.highRiskPending).toBe("awaiting_confirmation");
    expect(result.highRiskCanceled).toBe("canceled");
    expect(result.highRiskConfirmed).toBe("completed");
  });
});
