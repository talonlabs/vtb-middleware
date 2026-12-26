export function pngSize(bytes: Buffer | Uint8Array): { width: number; height: number } {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buffer.length >= 24 && buffer[0] === 0x89 && buffer[1] === 0x50) {
    return {
      width: Math.max(1, buffer.readUInt32BE(16)),
      height: Math.max(1, buffer.readUInt32BE(20)),
    };
  }
  return { width: 1, height: 1 };
}

export function toBase64(bytes: Buffer | Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
