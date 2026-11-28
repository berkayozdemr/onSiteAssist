/** Small fetch helper for the backend. All paths start with /api. In development Vite proxies them to :8787. */
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the API and checks the reply against a schema from @onsite/shared. */
export async function api<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "message" in body ? String(body.message) : response.statusText;
    throw new ApiError(response.status, message);
  }
  return schema.parse(body);
}
