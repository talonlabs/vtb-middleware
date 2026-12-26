/**
 * Deterministic 32-bit FNV-1a hash rendered as lowercase hex.
 * Used for stable element fingerprints across captures of the same tree.
 */
export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function stableFingerprint(parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
    if (partIndex > 0) {
      hash ^= 0x1f;
      hash = Math.imul(hash, 0x01000193);
    }
    const part = parts[partIndex] ?? "";
    for (let index = 0; index < part.length; index += 1) {
      hash ^= part.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return `fp_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
