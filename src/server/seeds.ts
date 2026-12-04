// Compact per-trial RNG state storage. 32-bit seeds are packed as a base64
// Uint32Array so 10,000 seeds occupy ~53 KB, far below Firestore's 1 MiB limit.
export const SEED_CHUNK = 10000;

export function encodeSeeds(seeds: Uint32Array): string {
  return Buffer.from(seeds.buffer, seeds.byteOffset, seeds.byteLength).toString('base64');
}

export function decodeSeeds(value: string): Uint32Array {
  const bytes = Buffer.from(value, 'base64');
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Uint32Array(copy.buffer);
}
