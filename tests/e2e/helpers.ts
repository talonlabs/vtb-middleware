import { findForbiddenPiiInPayload } from "@talonlabs/protocol";
import {
  PII_API_KEY,
  PII_CARD,
  PII_EMAIL,
  PII_PASSWORD,
  PII_PHONE,
  PII_TOKEN,
} from "../../examples/e2e-runner/app/labels.ts";
import {
  createE2eSession,
  type AdapterKind,
  type DriverKind,
  type E2eSession,
} from "../../examples/e2e-runner/index.ts";

export const ADAPTERS: AdapterKind[] = ["playwright", "agent-browser"];

export async function withSession(
  adapter: AdapterKind,
  run: (session: E2eSession) => Promise<void>,
  options: { driver?: DriverKind; actionDelayMs?: number } = {},
): Promise<void> {
  const session = await createE2eSession({
    adapter,
    driver: options.driver ?? "mock",
    actionDelayMs: options.actionDelayMs,
    sessionId: `sess_${adapter}_${Math.random().toString(16).slice(2)}`,
  });
  try {
    await run(session);
  } finally {
    await session.close();
  }
}

export function telemetryDump(session: E2eSession): string {
  return JSON.stringify(session.plugins.telemetrySink.store.list(session.sessionId));
}

export function assertNoSecrets(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const secret of [PII_PASSWORD, PII_EMAIL, PII_PHONE, PII_CARD, PII_TOKEN, PII_API_KEY]) {
    if (serialized.includes(secret)) {
      throw new Error(`Secret leaked into payload: ${secret}`);
    }
  }
  if (findForbiddenPiiInPayload(payload).length > 0) {
    throw new Error("Forbidden PII categories remain in payload.");
  }
}
