import { OverlayShapeSchema, type OverlayShape } from "@onsite/shared";

/** First match wins, so the more specific words come first ("nameplate of the heating system" is a nameplate). */
const RULES: [RegExp, OverlayShape][] = [
  [/name\s?plate|type\s?plate|rating plate|typenschild/i, "nameplate"],
  [/meter cabinet|fuse box|distribution board|consumer unit|z[aä]hlerschrank/i, "cabinet"],
  [/service connection|house connection|connection box|hausanschluss/i, "service_box"],
  [/\bmeter\b|z[aä]hler/i, "meter_display"],
  [/roof tile|\btile\b|dachziegel/i, "roof_tile"],
  [/wall|roof surface|scaffold|location|penetration|surroundings|exterior|facade/i, "wall_area"],
];

/**
 * Picks the outline for a photo slot from its title and description. Titles are free text from the checklist
 * template, so this is a best guess; anything unknown gets the plain frame.
 */
export function pickOverlayShape(title: string, description = ""): OverlayShape {
  const text = `${title} ${description}`;
  for (const [pattern, shape] of RULES) if (pattern.test(text)) return shape;
  return "frame";
}

/** A shape given in the link wins over the guess. */
export function overlayShapeFrom(param: string | null, title: string, description = ""): OverlayShape {
  const parsed = OverlayShapeSchema.safeParse(param);
  return parsed.success ? parsed.data : pickOverlayShape(title, description);
}
