/**
 * The passes of prepare.ts that are running now, by visit. It lives in a file of its own so that index.ts can
 * wait for a pass without importing prepare.ts, which imports index.ts.
 */
export const preparing = new Map<string, Promise<number>>();
