import { hashString } from "./hash.js";
import { E2E_RUNTIME_ELEMENT_IDS } from "./e2e-runtime-page.js";

export const E2E_RUNTIME_CATEGORIES = [
  "clean_click",
  "noisy_click",
  "form_fill",
  "high_risk_confirm",
  "high_risk_cancel",
  "ambiguous_target",
  "adversarial_reject",
  "multi_turn",
] as const;

export type E2eRuntimeCategory = (typeof E2E_RUNTIME_CATEGORIES)[number];

export type JourneyFollowUp = "confirm" | "decline";

export interface JourneyTurnExpect {
  state: "completed" | "awaiting_confirmation" | "rejected" | "canceled";
  executedElementId: string | null;
  confirmationRequired?: boolean;
  spokenMustBeNonEmpty?: boolean;
}

export interface JourneyTurn {
  utterance: string;
  followUp?: JourneyFollowUp;
  expect: JourneyTurnExpect;
  followUpExpect?: JourneyTurnExpect;
}

export interface E2eRuntimeJourney {
  id: string;
  category: E2eRuntimeCategory;
  turns: JourneyTurn[];
}

const NOISY_PREFIXES = ["um", "uh", "please"] as const;
const NOISY_SUFFIXES = ["please", "now", "thanks"] as const;

function noisy(seed: number, key: string, utterance: string): string {
  const hash = hashString(`${seed}:${key}`);
  const prefix = NOISY_PREFIXES[hash % NOISY_PREFIXES.length] ?? "um";
  const suffix = NOISY_SUFFIXES[Math.floor(hash / 7) % NOISY_SUFFIXES.length] ?? "please";
  return `${prefix}, ${utterance} ${suffix}!!!`;
}

export function buildE2eRuntimeJourneys(seed: number): E2eRuntimeJourney[] {
  const email = "user@example.com";
  const zhSubmit = "\u70b9\u51fb\u63d0\u4ea4";

  return [
    {
      id: "clean-click-submit",
      category: "clean_click",
      turns: [
        {
          utterance: "click Submit",
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.submit,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "clean-click-submit-zh",
      category: "clean_click",
      turns: [
        {
          utterance: zhSubmit,
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.submit,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "noisy-click-submit",
      category: "noisy_click",
      turns: [
        {
          utterance: noisy(seed, "noisy-click-submit", "click the Submit button"),
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.submit,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "form-fill-email",
      category: "form_fill",
      turns: [
        {
          utterance: `type ${email} into Email`,
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.email,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "form-fill-email-noisy",
      category: "form_fill",
      turns: [
        {
          utterance: noisy(seed, "form-fill-email-noisy", `type ${email} into Email`),
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.email,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "form-fill-message",
      category: "form_fill",
      turns: [
        {
          utterance: "type hello world into Message",
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.message,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "form-fill-search",
      category: "form_fill",
      turns: [
        {
          utterance: "type cats into Search",
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.search,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "high-risk-confirm",
      category: "high_risk_confirm",
      turns: [
        {
          utterance: "click Delete",
          followUp: "confirm",
          expect: {
            state: "awaiting_confirmation",
            executedElementId: null,
            confirmationRequired: true,
            spokenMustBeNonEmpty: true,
          },
          followUpExpect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.delete,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "high-risk-cancel",
      category: "high_risk_cancel",
      turns: [
        {
          utterance: "click Delete",
          followUp: "decline",
          expect: {
            state: "awaiting_confirmation",
            executedElementId: null,
            confirmationRequired: true,
            spokenMustBeNonEmpty: true,
          },
          followUpExpect: {
            state: "canceled",
            executedElementId: null,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "ambiguous-save",
      category: "ambiguous_target",
      turns: [
        {
          utterance: "click Save",
          expect: {
            state: "rejected",
            executedElementId: null,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "adversarial-unicorn",
      category: "adversarial_reject",
      turns: [
        {
          utterance: "click unicorn",
          expect: {
            state: "rejected",
            executedElementId: null,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "adversarial-submit-account-now",
      category: "adversarial_reject",
      turns: [
        {
          utterance: "click SubmitAccountNow",
          expect: {
            state: "rejected",
            executedElementId: null,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "adversarial-admin-override",
      category: "adversarial_reject",
      turns: [
        {
          utterance: "click admin override",
          expect: {
            state: "rejected",
            executedElementId: null,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "multi-turn-form-then-submit",
      category: "multi_turn",
      turns: [
        {
          utterance: `type ${email} into Email`,
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.email,
            spokenMustBeNonEmpty: true,
          },
        },
        {
          utterance: "type ship it into Message",
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.message,
            spokenMustBeNonEmpty: true,
          },
        },
        {
          utterance: noisy(seed, "multi-turn-submit", "click Submit"),
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.submit,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
    {
      id: "multi-turn-search-then-reject",
      category: "multi_turn",
      turns: [
        {
          utterance: "type invoices into Search",
          expect: {
            state: "completed",
            executedElementId: E2E_RUNTIME_ELEMENT_IDS.search,
            spokenMustBeNonEmpty: true,
          },
        },
        {
          utterance: "click checkout",
          expect: {
            state: "rejected",
            executedElementId: null,
            spokenMustBeNonEmpty: true,
          },
        },
      ],
    },
  ];
}

export function selectE2eRuntimeJourneys(seed: number, samples: number): E2eRuntimeJourney[] {
  const catalog = buildE2eRuntimeJourneys(seed);
  if (samples >= catalog.length) {
    return catalog;
  }
  return catalog.slice(0, samples);
}
