const VITEST_STUB_URL = new URL("./e2e-runtime-vitest-stub.ts", import.meta.url).href;

export async function resolve(
  specifier: string,
  context: unknown,
  nextResolve: (specifier: string, context: unknown) => Promise<unknown>,
): Promise<unknown> {
  if (specifier === "vitest") {
    return {
      shortCircuit: true,
      url: VITEST_STUB_URL,
    };
  }
  return nextResolve(specifier, context);
}
