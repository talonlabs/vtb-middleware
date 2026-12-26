/** Minimal vitest stand-in so the E2E runtime CLI can load @talonlabs/adapter-spi under tsx. */
export function describe(): void {}
export function it(): void {}
export function expect(): Record<string, never> {
  return {};
}
export const vi = {};
