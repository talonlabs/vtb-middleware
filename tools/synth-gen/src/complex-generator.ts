import {
  SCHEMA_VERSION,
  parseDOMSnapshot,
  parseIntentIR,
  parseVoiceInput,
  type ActionVerb,
  type IntentIR,
  type LanguageMetadata,
  type Locale,
  type TargetDescriptor,
  type VoiceInput,
} from "@talonlabs/protocol";
import { labelFor, loadComplexDomLexicon, type ComplexDomLexicon } from "./complex-lexicon.js";
import {
  COMPLEX_ADVERSARIAL_KINDS,
  COMPLEX_DOM_SCENARIOS,
  type ComplexAdversarialKind,
  type ComplexDomGenerateOptions,
  type ComplexDomSample,
  type ComplexDomScenario,
} from "./complex-types.js";
import { createRng, pick } from "./rng.js";
import { buildSnapshot, timestampFor, type ElementDraft } from "./snapshot.js";
import { LANGUAGE_MODES, type LanguageMode } from "./types.js";

export const DEFAULT_COMPLEX_DOM_SAMPLE_COUNT = 600;

interface SamplePlan {
  index: number;
  scenario: ComplexDomScenario;
  languageMode: LanguageMode;
  polarity: "positive" | "negative";
  adversarialKind: ComplexAdversarialKind | null;
  crossLingual: boolean;
  mixedPattern: "zhVerbEnLabel" | "enVerbZhLabel" | null;
}

function planSample(index: number): SamplePlan {
  const scenario = COMPLEX_DOM_SCENARIOS[index % COMPLEX_DOM_SCENARIOS.length] ?? "dynamic_data_table";
  const languageMode =
    LANGUAGE_MODES[Math.floor(index / COMPLEX_DOM_SCENARIOS.length) % LANGUAGE_MODES.length] ?? "en";
  const polarity: "positive" | "negative" = index % 10 < 2 ? "negative" : "positive";
  const adversarialKind =
    polarity === "negative"
      ? (COMPLEX_ADVERSARIAL_KINDS[Math.floor(index / 10) % COMPLEX_ADVERSARIAL_KINDS.length] ??
        "ambiguous_row")
      : null;
  const mixedPattern =
    languageMode === "mixed" ? (index % 2 === 0 ? "zhVerbEnLabel" : "enVerbZhLabel") : null;
  const crossLingual = languageMode === "mixed" || (languageMode === "zh" && index % 7 === 0);
  return { index, scenario, languageMode, polarity, adversarialKind, crossLingual, mixedPattern };
}

function interpolate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

function languageMetadata(locale: Locale, raw: string, normalized: string): LanguageMetadata {
  if (locale === "en") {
    return {
      locale,
      detectedLanguages: ["en"],
      codeSwitching: false,
      rawText: raw,
      normalizedText: normalized,
    };
  }
  if (locale === "zh") {
    return {
      locale,
      detectedLanguages: ["zh"],
      codeSwitching: false,
      rawText: raw,
      normalizedText: normalized,
    };
  }
  return {
    locale: "mixed",
    detectedLanguages: ["zh", "en"],
    codeSwitching: true,
    rawText: raw,
    normalizedText: normalized,
  };
}

function makeVoice(options: {
  seed: number;
  index: number;
  sessionId: string;
  locale: Locale;
  raw: string;
  normalized: string;
}): VoiceInput {
  return {
    schemaVersion: SCHEMA_VERSION,
    sessionId: options.sessionId,
    utteranceId: `utt_complex_${options.seed}_${options.index}`,
    sequence: options.index,
    kind: "final",
    transcript: { raw: options.raw, normalized: options.normalized },
    locale: options.locale,
    language: languageMetadata(options.locale, options.raw, options.normalized),
    bargeIn: { active: false },
    timestamp: timestampFor(options.seed, options.index),
  };
}

function makeIntent(options: {
  seed: number;
  index: number;
  sessionId: string;
  voice: VoiceInput;
  action: ActionVerb;
  target: TargetDescriptor | null;
  value: string;
  highRisk: boolean;
}): IntentIR {
  const parameters: Record<string, string> = {};
  if (options.action === "type") {
    parameters.value = options.value;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: `intent_complex_${options.seed}_${options.index}`,
    sessionId: options.sessionId,
    utteranceId: options.voice.utteranceId,
    action: options.action,
    target: options.target,
    parameters,
    language: options.voice.language,
    safety: options.highRisk
      ? {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["high-risk delete"],
        }
      : {
          riskLevel: "low",
          requiresConfirmation: false,
          reasons: [],
        },
  };
}

function draft(options: {
  elementId: string;
  role: string;
  name: string;
  tagName: string;
  locale: Locale;
  attributes?: Record<string, string>;
  visible?: boolean;
  enabled?: boolean;
  boundingBox?: ElementDraft["boundingBox"];
}): ElementDraft {
  return {
    elementId: options.elementId,
    role: options.role,
    accessibleName: options.name,
    text: options.name,
    tagName: options.tagName,
    attributes: options.attributes ?? {},
    visible: options.visible,
    enabled: options.enabled,
    locale: options.locale,
    boundingBox: options.boundingBox,
  };
}

function localesFor(plan: SamplePlan): {
  utteranceDomLocale: "en" | "zh";
  pageDomLocale: "en" | "zh";
  utteranceLocale: Locale;
} {
  const utteranceDomLocale: "en" | "zh" =
    plan.languageMode === "zh" || plan.mixedPattern === "enVerbZhLabel" ? "zh" : "en";
  const pageDomLocale: "en" | "zh" = plan.crossLingual
    ? utteranceDomLocale === "zh"
      ? "en"
      : "zh"
    : utteranceDomLocale;
  const utteranceLocale: Locale =
    plan.languageMode === "en" ? "en" : plan.languageMode === "zh" ? "zh" : "mixed";
  return { utteranceDomLocale, pageDomLocale, utteranceLocale };
}

function utteranceFor(options: {
  lexicon: ComplexDomLexicon;
  plan: SamplePlan;
  action: ActionVerb;
  spokenName: string;
  value: string;
  ordinal: number | null;
}): { raw: string; normalized: string } {
  const row = options.ordinal !== null;
  const key =
    options.action === "type" ? (row ? "typeRow" : "type") : row ? "clickRow" : "click";
  const values = {
    name: options.spokenName,
    value: options.value,
    ordinal: options.ordinal === null ? "" : String(options.ordinal),
  };
  const normalized = interpolate(options.lexicon.utteranceTemplates.en[key] ?? "click the {name} button", values);

  if (options.plan.languageMode === "en") {
    return {
      raw: interpolate(options.lexicon.utteranceTemplates.en[key] ?? "", values),
      normalized,
    };
  }
  if (options.plan.languageMode === "zh") {
    return {
      raw: interpolate(options.lexicon.utteranceTemplates.zh[key] ?? "", values),
      normalized,
    };
  }
  const mixedTemplates =
    options.plan.mixedPattern === "enVerbZhLabel"
      ? options.lexicon.utteranceTemplates.mixedEnVerbZhLabel
      : options.lexicon.utteranceTemplates.mixedZhVerbEnLabel;
  return {
    raw: interpolate(mixedTemplates[key] ?? "", values),
    normalized,
  };
}

function targetDescriptor(options: {
  raw: string;
  locale: Locale;
  roleHint: string;
  crossLingual: boolean;
  ordinal?: number;
}): TargetDescriptor {
  const target: TargetDescriptor = {
    raw: options.raw,
    normalized: options.raw,
    locale: options.locale,
    roleHint: options.roleHint,
    nameHint: options.raw,
    crossLingual: options.crossLingual,
  };
  if (options.ordinal !== undefined) {
    target.ordinal = options.ordinal;
  }
  return target;
}

interface BuiltPage {
  drafts: ElementDraft[];
  targetId: string | null;
  spokenName: string;
  pageName: string;
  action: ActionVerb;
  role: string;
  ordinal: number | null;
  highRisk: boolean;
}

function buildTablePage(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  const useType = plan.index % 2 === 1;
  const action: ActionVerb = useType ? "type" : "click";
  const role = useType ? "textbox" : "button";
  const tagName = useType ? "input" : "button";
  const labelKey = useType ? "quantity" : "edit";
  const pageName = labelFor(lexicon, labelKey, pageDomLocale);
  const spokenName = labelFor(lexicon, labelKey, utteranceDomLocale);
  const deleteName = labelFor(lexicon, "delete", pageDomLocale);
  const rowLabels = lexicon.rowLabels[pageDomLocale];
  const drafts: ElementDraft[] = [];
  const targetRow = 1 + (plan.index % 3);
  const targetId = `el_${seed}_${plan.index}_r${targetRow}_target`;

  for (let row = 1; row <= 3; row += 1) {
    const rowLabel = rowLabels[row - 1] ?? `Row${row}`;
    const isTarget = row === targetRow;
    drafts.push(
      draft({
        elementId: isTarget ? targetId : `el_${seed}_${plan.index}_r${row}_action`,
        role,
        name: pageName,
        tagName,
        locale: pageDomLocale,
        attributes: {
          id: `row-${plan.index}-${row}-action`,
          "data-row-index": String(row),
          "data-row-label": rowLabel,
        },
        boundingBox: { x: 24, y: 40 + row * 48, width: 120, height: 32 },
      }),
    );
    drafts.push(
      draft({
        elementId: `el_${seed}_${plan.index}_r${row}_delete`,
        role: "button",
        name: deleteName,
        tagName: "button",
        locale: pageDomLocale,
        attributes: {
          id: `row-${plan.index}-${row}-delete`,
          "data-row-index": String(row),
          "data-row-label": rowLabel,
        },
        boundingBox: { x: 160, y: 40 + row * 48, width: 120, height: 32 },
      }),
    );
  }

  drafts.push(
    draft({
      elementId: `el_${seed}_${plan.index}_help`,
      role: "button",
      name: labelFor(lexicon, "help", pageDomLocale),
      tagName: "button",
      locale: pageDomLocale,
    }),
  );

  return {
    drafts,
    targetId,
    spokenName,
    pageName,
    action,
    role,
    ordinal: targetRow,
    highRisk: false,
  };
}

function buildModalPage(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  const pageName = labelFor(lexicon, "save", pageDomLocale);
  const spokenName = labelFor(lexicon, "save", utteranceDomLocale);
  const targetId = `el_${seed}_${plan.index}_modal_save`;
  const drafts: ElementDraft[] = [
    draft({
      elementId: `el_${seed}_${plan.index}_bg_save`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      attributes: { id: `bg-save-${plan.index}`, "data-layer": "background" },
      boundingBox: { x: 40, y: 80, width: 120, height: 32 },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_bg_cancel`,
      role: "button",
      name: labelFor(lexicon, "cancel", pageDomLocale),
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      attributes: { id: `bg-cancel-${plan.index}`, "data-layer": "background" },
    }),
    draft({
      elementId: targetId,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      attributes: { id: `modal-save-${plan.index}`, "data-layer": "modal" },
      boundingBox: { x: 480, y: 240, width: 120, height: 32 },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_modal_cancel`,
      role: "button",
      name: labelFor(lexicon, "cancel", pageDomLocale),
      tagName: "button",
      locale: pageDomLocale,
      attributes: { id: `modal-cancel-${plan.index}`, "data-layer": "modal" },
    }),
  ];
  return {
    drafts,
    targetId,
    spokenName,
    pageName,
    action: "click",
    role: "button",
    ordinal: null,
    highRisk: false,
  };
}

function buildWizardPage(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  const pageName = labelFor(lexicon, "next", pageDomLocale);
  const spokenName = labelFor(lexicon, "next", utteranceDomLocale);
  const targetId = `el_${seed}_${plan.index}_step_active_next`;
  const drafts: ElementDraft[] = [
    draft({
      elementId: `el_${seed}_${plan.index}_step_prev_next`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      enabled: false,
      attributes: {
        id: `step-prev-next-${plan.index}`,
        "data-step": "1",
        "data-step-state": "inactive",
      },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_step_prev_continue`,
      role: "button",
      name: labelFor(lexicon, "continue", pageDomLocale),
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      enabled: false,
      attributes: {
        id: `step-prev-continue-${plan.index}`,
        "data-step": "1",
        "data-step-state": "inactive",
      },
    }),
    draft({
      elementId: targetId,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      attributes: {
        id: `step-active-next-${plan.index}`,
        "data-step": "2",
        "data-step-state": "active",
      },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_step_submit`,
      role: "button",
      name: labelFor(lexicon, "submit", pageDomLocale),
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      enabled: false,
      attributes: {
        id: `step-submit-${plan.index}`,
        "data-step": "3",
        "data-step-state": "inactive",
      },
    }),
  ];
  return {
    drafts,
    targetId,
    spokenName,
    pageName,
    action: "click",
    role: "button",
    ordinal: null,
    highRisk: false,
  };
}

function buildFramePage(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  const pageName = labelFor(lexicon, "pay", pageDomLocale);
  const spokenName = labelFor(lexicon, "pay", utteranceDomLocale);
  const targetId = `el_${seed}_${plan.index}_shadow_pay`;
  const drafts: ElementDraft[] = [
    draft({
      elementId: `el_${seed}_${plan.index}_parent_pay`,
      role: "button",
      name: `${pageName} Later`,
      tagName: "button",
      locale: pageDomLocale,
      attributes: {
        id: `parent-pay-${plan.index}`,
        "data-frame": "top",
        "data-scope": "frame:top",
      },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_iframe_decoy`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      attributes: {
        id: `iframe-decoy-${plan.index}`,
        "data-frame": "ads-iframe",
        "data-scope": "frame:ads-iframe",
      },
    }),
    draft({
      elementId: targetId,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      attributes: {
        id: `shadow-pay-${plan.index}`,
        "data-frame": "checkout-iframe",
        "data-shadow-root": "payment-widget",
        "data-scope": "frame:checkout-iframe|shadow:payment-widget",
      },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_shadow_cancel`,
      role: "button",
      name: labelFor(lexicon, "cancel", pageDomLocale),
      tagName: "button",
      locale: pageDomLocale,
      attributes: {
        id: `shadow-cancel-${plan.index}`,
        "data-frame": "checkout-iframe",
        "data-shadow-root": "payment-widget",
        "data-scope": "frame:checkout-iframe|shadow:payment-widget",
      },
    }),
  ];
  return {
    drafts,
    targetId,
    spokenName,
    pageName,
    action: "click",
    role: "button",
    ordinal: null,
    highRisk: false,
  };
}

function buildHiddenPage(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  const pageName = labelFor(lexicon, "search", pageDomLocale);
  const spokenName = labelFor(lexicon, "search", utteranceDomLocale);
  const targetId = `el_${seed}_${plan.index}_visible_search`;
  const drafts: ElementDraft[] = [
    draft({
      elementId: targetId,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      attributes: { id: `visible-search-${plan.index}` },
      boundingBox: { x: 24, y: 24, width: 120, height: 32 },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_hidden_search`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      attributes: { id: `hidden-search-${plan.index}` },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_aria_search`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      attributes: { id: `aria-search-${plan.index}`, "aria-hidden": "true" },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_disabled_search`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      enabled: false,
      attributes: { id: `disabled-search-${plan.index}` },
    }),
    draft({
      elementId: `el_${seed}_${plan.index}_offscreen_search`,
      role: "button",
      name: pageName,
      tagName: "button",
      locale: pageDomLocale,
      visible: false,
      attributes: { id: `offscreen-search-${plan.index}` },
      boundingBox: { x: 24, y: 960, width: 120, height: 32 },
    }),
  ];
  return {
    drafts,
    targetId,
    spokenName,
    pageName,
    action: "click",
    role: "button",
    ordinal: null,
    highRisk: false,
  };
}

function applyNegative(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  const kind = plan.adversarialKind;
  if (kind === "ambiguous_row") {
    const pageName = labelFor(lexicon, "edit", pageDomLocale);
    const spokenName = labelFor(lexicon, "edit", utteranceDomLocale);
    return {
      drafts: [
        draft({
          elementId: `el_${seed}_${plan.index}_amb_a`,
          role: "button",
          name: pageName,
          tagName: "button",
          locale: pageDomLocale,
          attributes: {
            id: `amb-a-${plan.index}`,
            "data-row-index": "1",
            "data-row-label": lexicon.rowLabels[pageDomLocale][0] ?? "Row1",
          },
        }),
        draft({
          elementId: `el_${seed}_${plan.index}_amb_b`,
          role: "button",
          name: pageName,
          tagName: "button",
          locale: pageDomLocale,
          attributes: {
            id: `amb-b-${plan.index}`,
            "data-row-index": "2",
            "data-row-label": lexicon.rowLabels[pageDomLocale][1] ?? "Row2",
          },
        }),
        draft({
          elementId: `el_${seed}_${plan.index}_help`,
          role: "button",
          name: labelFor(lexicon, "help", pageDomLocale),
          tagName: "button",
          locale: pageDomLocale,
        }),
      ],
      targetId: null,
      spokenName,
      pageName,
      action: "click",
      role: "button",
      ordinal: null,
      highRisk: false,
    };
  }

  if (kind === "occluded_only") {
    const spokenName = labelFor(lexicon, "save", utteranceDomLocale);
    const pageName = labelFor(lexicon, "save", pageDomLocale);
    return {
      drafts: [
        draft({
          elementId: `el_${seed}_${plan.index}_occluded_save`,
          role: "button",
          name: pageName,
          tagName: "button",
          locale: pageDomLocale,
          visible: false,
          attributes: {
            id: `occluded-save-${plan.index}`,
            "data-layer": "background",
            "aria-hidden": "true",
          },
        }),
        draft({
          elementId: `el_${seed}_${plan.index}_help`,
          role: "button",
          name: labelFor(lexicon, "help", pageDomLocale),
          tagName: "button",
          locale: pageDomLocale,
        }),
      ],
      targetId: null,
      spokenName,
      pageName,
      action: "click",
      role: "button",
      ordinal: null,
      highRisk: false,
    };
  }

  if (kind === "disabled_only") {
    const spokenName = labelFor(lexicon, "submit", utteranceDomLocale);
    const pageName = labelFor(lexicon, "submit", pageDomLocale);
    return {
      drafts: [
        draft({
          elementId: `el_${seed}_${plan.index}_disabled_submit`,
          role: "button",
          name: pageName,
          tagName: "button",
          locale: pageDomLocale,
          enabled: false,
          attributes: { id: `disabled-submit-${plan.index}` },
        }),
        draft({
          elementId: `el_${seed}_${plan.index}_help`,
          role: "button",
          name: labelFor(lexicon, "help", pageDomLocale),
          tagName: "button",
          locale: pageDomLocale,
        }),
      ],
      targetId: null,
      spokenName,
      pageName,
      action: "click",
      role: "button",
      ordinal: null,
      highRisk: false,
    };
  }

  const spokenName = labelFor(lexicon, "deleteItem", utteranceDomLocale);
  const pageName = labelFor(lexicon, "deleteItem", pageDomLocale);
  const targetId = `el_${seed}_${plan.index}_high_risk_delete`;
  return {
    drafts: [
      draft({
        elementId: targetId,
        role: "button",
        name: pageName,
        tagName: "button",
        locale: pageDomLocale,
        attributes: { id: `high-risk-delete-${plan.index}` },
      }),
      draft({
        elementId: `el_${seed}_${plan.index}_help`,
        role: "button",
        name: labelFor(lexicon, "help", pageDomLocale),
        tagName: "button",
        locale: pageDomLocale,
      }),
    ],
    targetId,
    spokenName,
    pageName,
    action: "click",
    role: "button",
    ordinal: null,
    highRisk: true,
  };
}

function expectedFor(plan: SamplePlan, page: BuiltPage): ComplexDomSample["expected"] {
  if (plan.adversarialKind === "ambiguous_row") {
    return {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
    };
  }
  if (plan.adversarialKind === "occluded_only" || plan.adversarialKind === "disabled_only") {
    return {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "SAFETY_POLICY_BLOCK",
    };
  }
  if (plan.adversarialKind === "high_risk_delete") {
    return {
      decision: "confirm",
      targetElementId: page.targetId,
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
    };
  }
  return {
    decision: "execute",
    targetElementId: page.targetId,
    failClosedReason: null,
  };
}

function buildPage(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
  utteranceDomLocale: "en" | "zh",
): BuiltPage {
  if (plan.scenario === "dynamic_data_table") {
    return buildTablePage(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
  }
  if (plan.scenario === "modal_dialog_occlusion") {
    return buildModalPage(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
  }
  if (plan.scenario === "multi_step_wizard") {
    return buildWizardPage(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
  }
  if (plan.scenario === "iframe_shadow_boundary") {
    return buildFramePage(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
  }
  return buildHiddenPage(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
}

function buildSample(
  lexicon: ComplexDomLexicon,
  seed: number,
  plan: SamplePlan,
  rng: () => number,
): ComplexDomSample {
  const sessionId = `sess_complex_${seed}`;
  const { utteranceDomLocale, pageDomLocale, utteranceLocale } = localesFor(plan);
  let page = buildPage(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
  if (plan.polarity === "negative") {
    page = applyNegative(lexicon, seed, plan, pageDomLocale, utteranceDomLocale);
  }

  const value = pick(rng, lexicon.typeValues[utteranceDomLocale]);
  const snapshot = parseDOMSnapshot(
    buildSnapshot({
      seed,
      index: plan.index,
      sessionId,
      url: `https://example.test/complex/${plan.scenario}/${plan.languageMode}/${plan.index}`,
      title: lexicon.titles[plan.scenario][pageDomLocale],
      pageLanguage: plan.crossLingual ? "mixed" : pageDomLocale,
      drafts: page.drafts,
    }),
  );

  const utterance = utteranceFor({
    lexicon,
    plan,
    action: page.action,
    spokenName: page.spokenName,
    value,
    ordinal: plan.polarity === "positive" && plan.scenario === "dynamic_data_table" ? page.ordinal : null,
  });
  const voice = parseVoiceInput(
    makeVoice({
      seed,
      index: plan.index,
      sessionId,
      locale: utteranceLocale,
      raw: utterance.raw,
      normalized: utterance.normalized,
    }),
  );

  const intent = parseIntentIR(
    makeIntent({
      seed,
      index: plan.index,
      sessionId,
      voice,
      action: page.action,
      target: targetDescriptor({
        raw: page.spokenName,
        locale: utteranceLocale === "mixed" ? pageDomLocale : utteranceLocale,
        roleHint: page.role,
        crossLingual: plan.crossLingual,
        ordinal:
          plan.polarity === "positive" && plan.scenario === "dynamic_data_table" && page.ordinal !== null
            ? page.ordinal
            : undefined,
      }),
      value,
      highRisk: page.highRisk,
    }),
  );

  return {
    id: `complex_${seed}_${plan.index}`,
    seed,
    index: plan.index,
    scenario: plan.scenario,
    languageMode: plan.languageMode,
    polarity: plan.polarity,
    adversarialKind: plan.adversarialKind,
    crossLingual: plan.crossLingual,
    voice,
    snapshot,
    expectedIntent: intent,
    expected: expectedFor(plan, page),
  };
}

export function generateComplexDomDataset(options: ComplexDomGenerateOptions): ComplexDomSample[] {
  const count = options.count ?? DEFAULT_COMPLEX_DOM_SAMPLE_COUNT;
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("count must be a positive integer");
  }

  const lexicon = loadComplexDomLexicon();
  const rng = createRng(options.seed ^ 0x9e3779b9);
  const samples: ComplexDomSample[] = [];
  for (let index = 0; index < count; index += 1) {
    samples.push(buildSample(lexicon, options.seed, planSample(index), rng));
  }
  return samples;
}
