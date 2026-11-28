/** "19:34" or "1:02:15" from seconds. */
export function formatTime(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return null;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** "tile_type = frankfurt_pan" becomes { key: "Tile type", value: "frankfurt pan" }. */
export function readableFact(label: string | undefined): { key: string; value: string } | null {
  if (!label) return null;
  const [key, ...rest] = label.split(" = ");
  if (!key) return null;
  const words = key.replace(/_/g, " ").replace(/\b(pv|hp)\b/g, (match) => match.toUpperCase());
  return { key: words.charAt(0).toUpperCase() + words.slice(1), value: rest.join(" = ").replace(/_/g, " ") };
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `Today, ${time}` : `${date.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

export const percent = (confidence: number) => `${Math.round(confidence * 100)}%`;

/** Checklist descriptions are Markdown with the odd HTML tag. The cards show them as plain text. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .trim();
}
