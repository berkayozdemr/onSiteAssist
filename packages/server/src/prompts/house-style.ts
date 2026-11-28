/**
 * The company's own style for everything written to homeowners: its name, the tone and one house rule. Set by
 * an admin in the app (Admin page, "Homeowner messages"). Added to the end of the system prompts that write
 * to homeowners. With nothing set it adds nothing, so the prompts are exactly as they were tested.
 */
import type { MessageTone } from "@onsite/shared";

export type HouseStyle = { company: string | null; tone: MessageTone; note: string | null };

const TONE: Record<MessageTone, string> = {
  friendly: "",
  formal: "Write formally and politely, the way a company writes to a customer it does not know. No colloquial words.",
  short: "Write as briefly as you can: one or two short sentences, no filler.",
};

export function houseStyle(style: HouseStyle): string {
  const rules = [
    style.company ? `The company is called "${style.company}". When you name who is writing, use this name. Never use another company name.` : "",
    TONE[style.tone],
    style.note ? `A rule of the company that always applies: ${style.note}` : "",
  ].filter(Boolean);
  return rules.length ? `\n\nHouse style:\n${rules.map((rule) => `- ${rule}`).join("\n")}` : "";
}

export const styleOf = (config: { company: { name: string | null }; outreach: { tone: MessageTone; note: string | null } }): HouseStyle => ({
  company: config.company.name,
  tone: config.outreach.tone,
  note: config.outreach.note,
});

/** Who a fixed sentence says is writing: the company, or "your energy consultant". */
export const senderName = (company: string | null) => company ?? "your energy consultant";
