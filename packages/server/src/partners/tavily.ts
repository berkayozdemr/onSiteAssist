/**
 * Tavily web search: a source link per risk rule, and the nameplate lookup.
 * Owner: partners thread. Both uses are extras, so every caller must work when this client is absent or fails.
 */
import type { Config } from "../config";
import { NotImplementedError } from "../errors";

export type WebResult = { title: string; url: string; content: string; score: number };

export interface TavilyClient {
  search(query: string, options?: { maxResults?: number; includeDomains?: string[] }): Promise<WebResult[]>;
}

export function createTavilyClient(_config: Config["tavily"]): TavilyClient {
  return {
    search: async () => {
      throw new NotImplementedError("partners/tavily.search");
    },
  };
}
