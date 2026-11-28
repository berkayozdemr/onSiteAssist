/** Creates the opaque ids used across the system, for example newId("v") gives "v_k3f9x2ab71qd". */
export type IdPrefix = "v" | "p" | "f" | "r" | "o" | "e";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export function newId(prefix: IdPrefix, length = 12): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length];
  return `${prefix}_${out}`;
}
