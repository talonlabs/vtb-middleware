export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/feedback" as const;

export { FeedbackGenerator } from "./feedback-generator.js";
export { catalogFor, type MessageCatalog } from "./messages.js";
export {
  InMemorySpeechOutputQueue,
  type InMemorySpeechOutputQueueOptions,
} from "./speech-output-queue.js";
export type {
  FeedbackCandidateView,
  FeedbackGenerateInput,
  SpeechOutputQueue,
  SpeechPrompt,
  StructuredUiFeedback,
} from "./types.js";
