/**
 * Tavily web search: a source link per risk rule, and the nameplate lookup.
 * Owner: partners thread. Both uses are extras, so every caller must work when this client is absent or fails.
 *
 * Uses POST https://api.tavily.com/search (https://docs.tavily.com) with plain fetch and a bearer key.
 * The callers are in src/weblookup: ruleSources.ts and nameplate.ts. Both cache their results in ClickHouse.
 */
import type { Config } from "../config";

export type WebResult = { title: string; url: string; content: string; score: number };

export interface TavilyClient {
  search(query: string, options?: { maxResults?: number; includeDomains?: string[] }): Promise<WebResult[]>;
}

export class TavilyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TavilyError";
  }
}

export function createTavilyClient(config: Config["tavily"], fetchFn: typeof fetch = fetch): TavilyClient {
  return {
    search: async (query, options) => {
      if (!config.apiKey) throw new TavilyError("Tavily is not configured. Set TAVILY_API_KEY.");
      const response = await fetchFn("https://api.tavily.com/search", {
        method: "POST",
        headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          query,
          search_depth: "basic",
          max_results: options?.maxResults ?? 5,
          ...(options?.includeDomains?.length ? { include_domains: options.includeDomains } : {}),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new TavilyError(`Tavily answered HTTP ${response.status}.`);
      const reply = (await response.json()) as { results?: Partial<WebResult>[] };
      return (reply.results ?? [])
        .filter((result): result is Partial<WebResult> & { url: string } => typeof result.url === "string" && /^https?:\/\//.test(result.url))
        .map((result) => ({ title: result.title ?? result.url, url: result.url, content: result.content ?? "", score: result.score ?? 0 }));
    },
  };
}
