import { describe, expect, it } from "vitest";
import { parseRepairHint } from "../src/phrases.ts";
import { isRepairFollowUp } from "../src/phrases.ts";

describe("repair follow-ups stay scoped to actual repair utterances", () => {
  it("does not treat a numbered type command as an ordinal repair", () => {
    expect(parseRepairHint("type Drain node 4 in Change Ticket")?.ordinal).toBe(4);
    expect(isRepairFollowUp("type Drain node 4 in Change Ticket")).toBe(false);
    expect(isRepairFollowUp("no, the second one")).toBe(true);
    expect(isRepairFollowUp("second")).toBe(true);
  });
});
