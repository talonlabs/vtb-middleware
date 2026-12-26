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
import {
  interpolate,
  loadAsrStressLexicon,
  type AsrControlLexicon,
  type AsrStressLexicon,
} from "./asr-lexicon.js";
import {
  ASR_ADVERSARIAL_KINDS,
  ASR_POSITIVE_NOISE_CATEGORIES,
  type AsrAdversarialKind,
  type AsrNoiseCategory,
  type AsrStressGenerateOptions,
  type AsrStressSample,
} from "./asr-types.js";
import { createRng, pick } from "./rng.js";
import { buildSnapshot, timestampFor, type ElementDraft } from "./snapshot.js";
import { LANGUAGE_MODES, type LanguageMode } from "./types.js";

export const DEFAULT_ASR_STRESS_SAMPLE_COUNT = 1000;

interface SamplePlan {
  index: number;
  noiseCategory: AsrNoiseCategory;
  languageMode: LanguageMode;
  polarity: "positive" | "negative";
  adversarialKind: AsrAdversarialKind | null;
  crossLingual: boolean;
  bilingualDom: boolean;
}

function planSample(index: number): SamplePlan {
  const polarity: "positive" | "negative" = index % 5 === 0 ? "negative" : "positive";
  const noiseCategory: AsrNoiseCategory =
    polarity === "negative"
      ? "adversarial_negative"
      : (ASR_POSITIVE_NOISE_CATEGORIES[(index % 5) - 1] ?? "asr_punctuation_whitespace");
  let languageMode =
    LANGUAGE_MODES[Math.floor(index / 5) % LANGUAGE_MODES.length] ?? "en";
  const adversarialKind =
    polarity === "negative"
      ? (ASR_ADVERSARIAL_KINDS[Math.floor(index / 5) % ASR_ADVERSARIAL_KINDS.length] ?? "missing_target")
      : null;

  if (noiseCategory === "code_switching_cross_lingual") {
    languageMode = index % 2 === 0 ? "mixed" : "zh";
  }

  const bilingualDom = noiseCategory === "code_switching_cross_lingual" && index % 4 === 1;
  const crossLingual =
    noiseCategory === "code_switching_cross_lingual" ||
    languageMode === "mixed" ||
    (languageMode === "zh" && index % 7 === 0);

  return {
    index,
    noiseCategory,
    languageMode,
    polarity,
    adversarialKind,
    crossLingual,
    bilingualDom,
  };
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
    utteranceId: `utt_asr_${options.seed}_${options.index}`,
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
    intentId: `intent_asr_${options.seed}_${options.index}`,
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
          reasons: ["high-risk destructive or payment action"],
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

function localesFor(plan: SamplePlan): {
  utteranceDomLocale: "en" | "zh";
  pageDomLocale: "en" | "zh";
  utteranceLocale: Locale;
} {
  const utteranceDomLocale: "en" | "zh" = plan.languageMode === "zh" ? "zh" : "en";
  const pageDomLocale: "en" | "zh" = plan.crossLingual
    ? utteranceDomLocale === "zh"
      ? "en"
      : "zh"
    : utteranceDomLocale;
  const utteranceLocale: Locale =
    plan.languageMode === "en" ? "en" : plan.languageMode === "zh" ? "zh" : "mixed";
  return { utteranceDomLocale, pageDomLocale, utteranceLocale };
}

function mixedCase(value: string, index: number): string {
  if (index % 3 === 0) {
    return value.toUpperCase();
  }
  if (index % 3 === 1) {
    return value
      .split("")
      .map((character, offset) => (offset % 2 === 0 ? character.toUpperCase() : character.toLowerCase()))
      .join("");
  }
  return value.toLowerCase();
}

function applyPunctuation(name: string, locale: "en" | "zh", lexicon: AsrStressLexicon, index: number): string {
  const template = lexicon.punctuation[locale][index % lexicon.punctuation[locale].length] ?? "  {name}??  ";
  const cased = locale === "en" ? mixedCase(name, index) : name;
  return interpolate(template, { name: cased });
}

function applyFiller(name: string, locale: "en" | "zh", lexicon: AsrStressLexicon, index: number): string {
  const template = lexicon.fillers[locale][index % lexicon.fillers[locale].length] ?? "um uh {name} please";
  return interpolate(template, { name });
}

function applyCodeSwitch(
  lexicon: AsrStressLexicon,
  control: AsrControlLexicon,
  index: number,
): string {
  const templates = [
    interpolate(lexicon.codeSwitch.zhVerbEnLabel, { en: control.label.en }),
    interpolate(lexicon.codeSwitch.enVerbZhLabel, { zh: control.label.zh }),
    interpolate(lexicon.codeSwitch.mixedFindEn, { en: control.label.en }),
    interpolate(lexicon.codeSwitch.mixedClickZh, { zh: control.label.zh }),
  ];
  return templates[index % templates.length] ?? templates[0] ?? control.label.en;
}

function ensureMixedUtterance(hint: string, plan: SamplePlan): string {
  if (plan.languageMode !== "mixed") {
    return hint;
  }
  const hasCjk = /[\u3400-\u9FFF\uF900-\uFAFF]/.test(hint);
  const hasLatin = /[A-Za-z]/.test(hint);
  if (hasCjk && hasLatin) {
    return hint;
  }
  if (hasLatin) {
    return `\u70b9\u51fb ${hint}`;
  }
  return `click ${hint}`;
}

function noisyHint(options: {
  lexicon: AsrStressLexicon;
  plan: SamplePlan;
  canonical: string;
  paraphrases: string[];
  utteranceDomLocale: "en" | "zh";
  control: AsrControlLexicon | null;
}): string {
  const { lexicon, plan, canonical, paraphrases, utteranceDomLocale, control } = options;
  if (plan.noiseCategory === "asr_punctuation_whitespace") {
    return applyPunctuation(canonical, utteranceDomLocale, lexicon, plan.index);
  }
  if (plan.noiseCategory === "colloquial_paraphrase") {
    return paraphrases[plan.index % paraphrases.length] ?? canonical;
  }
  if (plan.noiseCategory === "hesitation_filler") {
    return applyFiller(canonical, utteranceDomLocale, lexicon, plan.index);
  }
  if (plan.noiseCategory === "code_switching_cross_lingual" && control) {
    return applyCodeSwitch(lexicon, control, plan.index);
  }
  if (plan.adversarialKind === "missing_target" && plan.index % 10 === 0) {
    return applyFiller(canonical, utteranceDomLocale, lexicon, plan.index);
  }
  return applyPunctuation(canonical, utteranceDomLocale, lexicon, plan.index);
}

function draft(options: {
  elementId: string;
  role: string;
  name: string;
  tagName: string;
  locale: Locale;
  visible?: boolean;
  enabled?: boolean;
}): ElementDraft {
  return {
    elementId: options.elementId,
    role: options.role,
    accessibleName: options.name,
    text: options.name,
    tagName: options.tagName,
    attributes: { id: options.elementId },
    visible: options.visible,
    enabled: options.enabled,
    locale: options.locale,
  };
}

function distractorDrafts(
  lexicon: AsrStressLexicon,
  seed: number,
  plan: SamplePlan,
  pageDomLocale: "en" | "zh",
): ElementDraft[] {
  const names = plan.bilingualDom
    ? [lexicon.distractors.en[0] ?? "Notifications", lexicon.distractors.zh[1] ?? lexicon.distractors.zh[0] ?? ""]
    : lexicon.distractors[pageDomLocale];
  return names.filter((name) => name.length > 0).map((name, distractorIndex) =>
    draft({
      elementId: `el_asr_${seed}_${plan.index}_d${distractorIndex}`,
      role: "button",
      name,
      tagName: "button",
      locale: plan.bilingualDom && distractorIndex === 1 ? "zh" : pageDomLocale,
    }),
  );
}

function expectedFor(plan: SamplePlan, targetId: string | null): AsrStressSample["expected"] {
  if (plan.adversarialKind === "duplicate_name_decoy") {
    return {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
    };
  }
  if (plan.adversarialKind === "missing_target") {
    return {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "NO_CANDIDATE",
    };
  }
  if (plan.adversarialKind === "unexecutable_target") {
    return {
      decision: "reject",
      targetElementId: null,
      failClosedReason: "SAFETY_POLICY_BLOCK",
    };
  }
  if (plan.adversarialKind === "high_risk_confirmation") {
    return {
      decision: "confirm",
      targetElementId: targetId,
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
    };
  }
  return {
    decision: "execute",
    targetElementId: targetId,
    failClosedReason: null,
  };
}

function buildSample(
  lexicon: AsrStressLexicon,
  seed: number,
  plan: SamplePlan,
  rng: () => number,
): AsrStressSample {
  const sessionId = `sess_asr_${seed}`;
  const { utteranceDomLocale, pageDomLocale, utteranceLocale } = localesFor(plan);
  const control = lexicon.controls[plan.index % lexicon.controls.length] ?? lexicon.controls[0];
  if (!control) {
    throw new Error("ASR stress lexicon is missing controls");
  }

  const highRisk = plan.adversarialKind === "high_risk_confirmation";
  const action: ActionVerb = highRisk ? "click" : control.action;
  const role = highRisk ? "button" : control.role;
  const tagName = highRisk ? "button" : control.tagName;
  const value = pick(rng, lexicon.typeValues[utteranceDomLocale]);

  let pageName = control.label[pageDomLocale];
  let canonicalSpoken = control.label[utteranceDomLocale];
  let paraphrases = control.paraphrases[utteranceDomLocale];

  if (highRisk) {
    const highRiskIndex = Math.floor(rng() * lexicon.highRisk.en.length);
    pageName = lexicon.highRisk[pageDomLocale][highRiskIndex] ?? lexicon.highRisk[pageDomLocale][0] ?? pageName;
    canonicalSpoken =
      lexicon.highRisk[utteranceDomLocale][highRiskIndex] ??
      lexicon.highRisk[utteranceDomLocale][0] ??
      canonicalSpoken;
    paraphrases = lexicon.highRisk[utteranceDomLocale];
  }

  if (plan.adversarialKind === "missing_target") {
    const useChatter = Math.floor(plan.index / 5) % 2 === 0;
    const pool = useChatter ? lexicon.chatter : lexicon.missing;
    const missingIndex = Math.floor(rng() * pool.en.length);
    canonicalSpoken = pool[utteranceDomLocale][missingIndex] ?? pool[utteranceDomLocale][0] ?? canonicalSpoken;
    pageName = canonicalSpoken;
    paraphrases = [canonicalSpoken];
  }

  const spokenHint = ensureMixedUtterance(
    noisyHint({
      lexicon,
      plan,
      canonical: canonicalSpoken,
      paraphrases,
      utteranceDomLocale,
      control: plan.adversarialKind === "missing_target" ? null : control,
    }),
    plan,
  );

  const drafts: ElementDraft[] = [];
  const targetId = `el_asr_${seed}_${plan.index}_target`;
  const decoyId = `el_asr_${seed}_${plan.index}_decoy`;
  const pageLocaleForTarget: Locale = plan.bilingualDom ? pageDomLocale : pageDomLocale;

  if (plan.adversarialKind !== "missing_target") {
    drafts.push(
      draft({
        elementId: targetId,
        role,
        name: pageName,
        tagName,
        locale: pageLocaleForTarget,
        visible: plan.adversarialKind !== "unexecutable_target" || plan.index % 2 === 0,
        enabled: plan.adversarialKind !== "unexecutable_target" || plan.index % 2 === 1,
      }),
    );
  }

  if (plan.adversarialKind === "duplicate_name_decoy") {
    drafts.push(
      draft({
        elementId: decoyId,
        role,
        name: pageName,
        tagName,
        locale: pageLocaleForTarget,
      }),
    );
  }

  if (plan.bilingualDom && plan.adversarialKind !== "missing_target") {
    const siblingLocale: "en" | "zh" = pageDomLocale === "en" ? "zh" : "en";
    const siblingName = highRisk
      ? lexicon.highRisk[siblingLocale][0] ?? pageName
      : control.label[siblingLocale];
    if (siblingName !== pageName) {
      drafts.push(
        draft({
          elementId: `el_asr_${seed}_${plan.index}_sibling`,
          role,
          name: siblingName,
          tagName,
          locale: siblingLocale,
        }),
      );
    }
  }

  drafts.push(...distractorDrafts(lexicon, seed, plan, pageDomLocale));

  const snapshot = parseDOMSnapshot(
    buildSnapshot({
      seed,
      index: plan.index,
      sessionId,
      url: `https://example.test/asr/${plan.noiseCategory}/${plan.languageMode}/${plan.index}`,
      title: lexicon.titles[pageDomLocale],
      pageLanguage: plan.bilingualDom || plan.crossLingual ? "mixed" : pageDomLocale,
      drafts,
    }),
  );

  const voice = parseVoiceInput(
    makeVoice({
      seed,
      index: plan.index,
      sessionId,
      locale: utteranceLocale,
      raw: spokenHint,
      normalized: spokenHint,
    }),
  );

  const intent = parseIntentIR(
    makeIntent({
      seed,
      index: plan.index,
      sessionId,
      voice,
      action,
      target: targetDescriptor({
        raw: spokenHint,
        locale: utteranceLocale,
        roleHint: role,
        crossLingual: plan.crossLingual,
      }),
      value,
      highRisk,
    }),
  );

  return {
    id: `asr_${seed}_${plan.index}`,
    seed,
    index: plan.index,
    noiseCategory: plan.noiseCategory,
    languageMode: plan.languageMode,
    polarity: plan.polarity,
    adversarialKind: plan.adversarialKind,
    crossLingual: plan.crossLingual,
    voice,
    snapshot,
    expectedIntent: intent,
    expected: expectedFor(plan, plan.adversarialKind === "missing_target" ? null : targetId),
  };
}

export function generateAsrStressDataset(options: AsrStressGenerateOptions): AsrStressSample[] {
  const count = options.count ?? DEFAULT_ASR_STRESS_SAMPLE_COUNT;
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("count must be a positive integer");
  }

  const lexicon = loadAsrStressLexicon();
  const rng = createRng(options.seed ^ 0x85ebca6b);
  const samples: AsrStressSample[] = [];
  for (let index = 0; index < count; index += 1) {
    samples.push(buildSample(lexicon, options.seed, planSample(index), rng));
  }
  return samples;
}
