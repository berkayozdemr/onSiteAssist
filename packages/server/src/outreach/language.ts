/**
 * The homeowner's language in the WhatsApp chat.
 *
 * The bot's fixed sentences are written in English. The language of every message the homeowner writes is
 * read in the same Gemini call that reads the message (prompts/homeowner-chat.ts), remembered on the request
 * (chat.language) and carried over to the homeowner's next request. From then on everything the bot says,
 * fixed sentence or not, goes out in that language. A message with no language of its own (a date, a number,
 * "ok", a photo) changes nothing. Until the homeowner has written a sentence, the bot speaks the language of
 * the consultant's first message.
 *
 * A translation that cannot be trusted (a link changed, far too long, Gemini not available) is not used: the
 * English sentence goes out instead, which is what happened before this file existed.
 */
import type { OutreachRequest } from "@onsite/shared";
import { homeownerLanguagePrompt, HomeownerLanguageReplySchema, homeownerLanguageSystem } from "../prompts/homeowner-language";
import type { Deps } from "./textFacts";

/** The language the bot's fixed sentences are written in. */
export const BOT_LANGUAGE = "en";

/** A two-letter language code as the model gives it, or null when the message had no language of its own. */
export function languageCode(value: string | null | undefined): string | null {
  const code = (value ?? "").trim().toLowerCase().slice(0, 2);
  return /^[a-z]{2}$/.test(code) && code !== "un" ? code : null;
}

/** The language of the homeowner's most recent conversation, from the requests of one phone number. */
export function knownLanguage(requests: OutreachRequest[]): string | null {
  const latest = [...requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).find((request) => request.chat?.language);
  return languageCode(latest?.chat?.language);
}

// The fixed sentences repeat, so each is translated once per language and server copy.
const translations = new Map<string, string>();

/** For tests. */
export function clearTranslations(): void {
  translations.clear();
}

const LINK = /https?:\/\/[^\s]+/g;

/** `text` in the given language. English, an unknown language and a failed translation give `text` back. */
export async function inLanguage(deps: Deps, visitId: string, text: string, language: string | null | undefined): Promise<string> {
  const code = languageCode(language);
  if (!code || code === BOT_LANGUAGE || !text.trim()) return text;
  const key = `${code}\n${text}`;
  const known = translations.get(key);
  if (known) return known;
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: homeownerLanguageSystem,
      prompt: homeownerLanguagePrompt({ language: code, text }),
      schema: HomeownerLanguageReplySchema,
      visitId,
      step: "outreach",
      thinkingBudget: 0,
    });
    const translation = data.translation.trim();
    const links = text.match(LINK) ?? [];
    const kept = links.every((link) => translation.includes(link)) && (translation.match(LINK) ?? []).length === links.length;
    if (!translation || !kept || translation.length > text.length * 3 + 80) return text;
    translations.set(key, translation);
    if (translations.size > 2000) translations.delete(translations.keys().next().value as string);
    return translation;
  } catch {
    return text;
  }
}
