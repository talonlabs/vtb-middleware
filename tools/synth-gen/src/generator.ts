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
import { loadLexicon, type PageLexicon, type SynthLexicon } from "./lexicon.js";
import { createRng, pick } from "./rng.js";
import { buildSnapshot, timestampFor, type ElementDraft } from "./snapshot.js";
import {
  ADVERSARIAL_KINDS,
  LANGUAGE_MODES,
  TASK_CATEGORIES,
  type AdversarialKind,
  type GenerateOptions,
  type LanguageMode,
  type SynthSample,
  type TaskCategory,
} from "./types.js";

export const DEFAULT_SAMPLE_COUNT = 720;

interface SamplePlan {
  index: number;
  category: TaskCategory;
  languageMode: LanguageMode;
  polarity: "positive" | "negative";
  adversarialKind: AdversarialKind | null;
  crossLingual: boolean;
  mixedPattern: "zhVerbEnLabel" | "enVerbZhLabel" | null;
}

function planSample(index: number): SamplePlan {
  const category = TASK_CATEGORIES[index % TASK_CATEGORIES.length] ?? "navigation";
  const languageMode = LANGUAGE_MODES[Math.floor(index / TASK_CATEGORIES.length) % LANGUAGE_MODES.length] ?? "en";
  const polarity: "positive" | "negative" = index % 5 === 0 ? "negative" : "positive";
  const adversarialKind =
    polarity === "negative"
      ? (ADVERSARIAL_KINDS[Math.floor(index / 5) % ADVERSARIAL_KINDS.length] ?? "missing_target")
      : null;
  const mixedPattern =
    languageMode === "mixed" ? (index % 2 === 0 ? "zhVerbEnLabel" : "enVerbZhLabel") : null;
  const crossLingual = languageMode === "mixed" || (languageMode === "zh" && index % 7 === 0);
  return { index, category, languageMode, polarity, adversarialKind, crossLingual, mixedPattern };
}

function interpolate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

function languageMetadata(
  locale: Locale,
  raw: string,
  normalized: string,
): LanguageMetadata {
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

function actionFor(category: TaskCategory, adversarialKind: AdversarialKind | null): ActionVerb {
  if (adversarialKind === "high_risk_confirmation") {
    return "click";
  }
  if (category === "navigation") {
    return "click";
  }
  if (category === "form_filling") {
    return "type";
  }
  if (category === "filtering_sorting") {
    return "select";
  }
  return "click";
}

function roleFor(action: ActionVerb): { role: string; tagName: string } {
  if (action === "type") {
    return { role: "textbox", tagName: "input" };
  }
  if (action === "select") {
    return { role: "combobox", tagName: "select" };
  }
  return { role: "button", tagName: "button" };
}

function pageFor(
  lexicon: SynthLexicon,
  category: TaskCategory,
  domLocale: "en" | "zh",
): PageLexicon {
  return lexicon.pages[category][domLocale];
}

function templateKey(action: ActionVerb): string {
  if (action === "type" || action === "select" || action === "navigate" || action === "click") {
    return action;
  }
  return "click";
}

function buildUtterance(options: {
  lexicon: SynthLexicon;
  plan: SamplePlan;
  action: ActionVerb;
  spokenName: string;
  value: string;
}): { raw: string; normalized: string; locale: Locale } {
  const key = templateKey(options.action);
  const normalized = interpolate(
    options.lexicon.utteranceTemplates.en[key] ?? "click the {name} button",
    { name: options.spokenName, value: options.value },
  );

  if (options.plan.languageMode === "en") {
    return {
      raw: interpolate(options.lexicon.utteranceTemplates.en[key] ?? "", {
        name: options.spokenName,
        value: options.value,
      }),
      normalized,
      locale: "en",
    };
  }

  if (options.plan.languageMode === "zh" && !options.plan.crossLingual) {
    return {
      raw: interpolate(options.lexicon.utteranceTemplates.zh[key] ?? "", {
        name: options.spokenName,
        value: options.value,
      }),
      normalized,
      locale: "zh",
    };
  }

  if (options.plan.languageMode === "zh" && options.plan.crossLingual) {
    return {
      raw: interpolate(options.lexicon.utteranceTemplates.zh[key] ?? "", {
        name: options.spokenName,
        value: options.value,
      }),
      normalized,
      locale: "zh",
    };
  }

  const mixedTemplates =
    options.plan.mixedPattern === "enVerbZhLabel"
      ? options.lexicon.utteranceTemplates.mixedEnVerbZhLabel
      : options.lexicon.utteranceTemplates.mixedZhVerbEnLabel;
  return {
    raw: interpolate(mixedTemplates[key] ?? "", {
      name: options.spokenName,
      value: options.value,
    }),
    normalized,
    locale: "mixed",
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
  const language = languageMetadata(options.locale, options.raw, options.normalized);
  return {
    schemaVersion: SCHEMA_VERSION,
    sessionId: options.sessionId,
    utteranceId: `utt_${options.seed}_${options.index}`,
    sequence: options.index,
    kind: "final",
    transcript: { raw: options.raw, normalized: options.normalized },
    locale: options.locale,
    language,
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
  if (options.action === "type" || options.action === "select") {
    parameters.value = options.value;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: `intent_${options.seed}_${options.index}`,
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
          reasons: ["high-risk verb"],
        }
      : {
          riskLevel: "low",
          requiresConfirmation: false,
          reasons: [],
        },
  };
}

function targetDescriptor(options: {
  raw: string;
  locale: Locale;
  roleHint: string;
  crossLingual: boolean;
}): TargetDescriptor {
  return {
    raw: options.raw,
    normalized: options.raw,
    locale: options.locale,
    roleHint: options.roleHint,
    nameHint: options.raw,
    crossLingual: options.crossLingual,
  };
}

function buildSample(lexicon: SynthLexicon, seed: number, plan: SamplePlan, rng: () => number): SynthSample {
  const sessionId = `sess_${seed}`;
  const action = actionFor(plan.category, plan.adversarialKind);
  const { role, tagName } = roleFor(action);

  const utteranceDomLocale: "en" | "zh" =
    plan.languageMode === "zh" || plan.mixedPattern === "enVerbZhLabel" ? "zh" : "en";
  const pageDomLocale: "en" | "zh" = plan.crossLingual
    ? utteranceDomLocale === "zh"
      ? "en"
      : "zh"
    : utteranceDomLocale;

  const page = pageFor(lexicon, plan.category, pageDomLocale);
  const spokenPage = pageFor(lexicon, plan.category, utteranceDomLocale);
  const valuePool = action === "select" ? lexicon.selectValues[utteranceDomLocale] : lexicon.typeValues[utteranceDomLocale];
  const value = pick(rng, valuePool);

  let spokenName = pick(rng, spokenPage.targets);
  let pageName = plan.crossLingual
    ? (page.targets[spokenPage.targets.indexOf(spokenName)] ?? pick(rng, page.targets))
    : spokenName;

  if (plan.adversarialKind === "high_risk_confirmation") {
    spokenName = pick(rng, lexicon.highRisk[utteranceDomLocale]);
    pageName = plan.crossLingual
      ? pick(rng, lexicon.highRisk[pageDomLocale])
      : spokenName;
  }
  if (plan.adversarialKind === "missing_target") {
    spokenName = pick(rng, lexicon.missing[utteranceDomLocale]);
    pageName = spokenName;
  }

  const drafts: ElementDraft[] = [];
  const targetId = `el_${seed}_${plan.index}_target`;
  const decoyId = `el_${seed}_${plan.index}_decoy`;

  if (plan.adversarialKind !== "missing_target") {
    drafts.push({
      elementId: targetId,
      role,
      accessibleName: pageName,
      text: pageName,
      tagName,
      attributes: { id: `target-${plan.index}` },
      visible: plan.adversarialKind !== "unexecutable_target",
      enabled: plan.adversarialKind !== "unexecutable_target",
      locale: pageDomLocale,
    });
  }

  if (plan.adversarialKind === "duplicate_name_decoy") {
    drafts.push({
      elementId: decoyId,
      role,
      accessibleName: pageName,
      text: pageName,
      tagName,
      attributes: { id: `decoy-${plan.index}` },
      locale: pageDomLocale,
    });
  }

  for (const [distractorIndex, distractor] of page.distractors.entries()) {
    drafts.push({
      elementId: `el_${seed}_${plan.index}_d${distractorIndex}`,
      role: "button",
      accessibleName: distractor,
      text: distractor,
      tagName: "button",
      attributes: { id: `distractor-${plan.index}-${distractorIndex}` },
      locale: pageDomLocale,
    });
  }

  for (const [extraIndex, extra] of page.targets.entries()) {
    if (extra === pageName) {
      continue;
    }
    drafts.push({
      elementId: `el_${seed}_${plan.index}_x${extraIndex}`,
      role: "link",
      accessibleName: extra,
      text: extra,
      tagName: "a",
      attributes: { id: `extra-${plan.index}-${extraIndex}` },
      locale: pageDomLocale,
    });
  }

  const snapshot = parseDOMSnapshot(
    buildSnapshot({
      seed,
      index: plan.index,
      sessionId,
      url: `https://example.test/${plan.category}/${plan.languageMode}/${plan.index}`,
      title: page.title,
      pageLanguage: plan.crossLingual ? "mixed" : pageDomLocale,
      drafts,
    }),
  );

  const utterance = buildUtterance({
    lexicon,
    plan,
    action,
    spokenName,
    value,
  });
  const voice = parseVoiceInput(
    makeVoice({
      seed,
      index: plan.index,
      sessionId,
      locale: utterance.locale,
      raw: utterance.raw,
      normalized: utterance.normalized,
    }),
  );

  const highRisk = plan.adversarialKind === "high_risk_confirmation";
  const intent = parseIntentIR(
    makeIntent({
      seed,
      index: plan.index,
      sessionId,
      voice,
      action,
      target: targetDescriptor({
        raw: spokenName,
        locale: utterance.locale === "en" ? "en" : utterance.locale === "zh" ? "zh" : pageDomLocale,
        roleHint: role,
        crossLingual: plan.crossLingual,
      }),
      value,
      highRisk,
    }),
  );

  let expected: SynthSample["expected"];
  if (plan.adversarialKind === "duplicate_name_decoy") {
    expected = {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
    };
  } else if (plan.adversarialKind === "missing_target") {
    expected = {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "NO_CANDIDATE",
    };
  } else if (plan.adversarialKind === "unexecutable_target") {
    expected = {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "SAFETY_POLICY_BLOCK",
    };
  } else if (plan.adversarialKind === "high_risk_confirmation") {
    expected = {
      decision: "confirm",
      targetElementId: targetId,
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
    };
  } else {
    expected = {
      decision: "execute",
      targetElementId: targetId,
      failClosedReason: null,
    };
  }

  return {
    id: `sample_${seed}_${plan.index}`,
    seed,
    index: plan.index,
    category: plan.category,
    languageMode: plan.languageMode,
    polarity: plan.polarity,
    adversarialKind: plan.adversarialKind,
    crossLingual: plan.crossLingual,
    voice,
    snapshot,
    expectedIntent: intent,
    expected,
  };
}

export function generateColdStartDataset(options: GenerateOptions): SynthSample[] {
  const count = options.count ?? DEFAULT_SAMPLE_COUNT;
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("count must be a positive integer");
  }

  const lexicon = loadLexicon();
  const rng = createRng(options.seed);
  const samples: SynthSample[] = [];
  for (let index = 0; index < count; index += 1) {
    samples.push(buildSample(lexicon, options.seed, planSample(index), rng));
  }
  return samples;
}
