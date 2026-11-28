import type { Evidence, PhotoRecord, SegmentView } from "@onsite/shared";
import { photoUrl } from "../api";
import { formatTime, readableFact } from "../lib/format";
import { Icon } from "./Icon";

export type EvidenceContext = {
  visitId: string;
  photos: Map<string, PhotoRecord>;
  segments: Map<number, SegmentView>;
  openPhoto: (photoId: string) => void;
};

const ROLE: Record<string, string> = { consultant: "Consultant", homeowner: "Homeowner", other: "Someone else", unknown: "Speaker" };

function FactChip({ label }: { label: string | undefined }) {
  const fact = readableFact(label);
  if (!fact) return null;
  return (
    <p className="mt-2 inline-flex max-w-full items-baseline gap-1.5 rounded-md bg-zinc-100 px-2 py-1 text-xs text-zinc-600">
      <span className="shrink-0 text-zinc-500">{fact.key}</span>
      <span className="truncate font-medium text-ink">{fact.value}</span>
    </p>
  );
}

/** The quote inside its segment, highlighted, with the lines before and after for context. */
function Quote({ entry, context }: { entry: Extract<Evidence, { type: "transcript" }>; context: EvidenceContext }) {
  const segment = context.segments.get(entry.segment);
  const before = context.segments.get(entry.segment - 1);
  const after = context.segments.get(entry.segment + 1);
  const time = formatTime(segment?.timeSeconds);
  const role = ROLE[entry.speakerRole ?? segment?.speakerRole ?? "unknown"];
  const text = segment?.text ?? entry.quote;
  const at = text.toLowerCase().indexOf(entry.quote.toLowerCase());

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-800 ring-1 ring-inset ring-sky-600/20">
          <Icon name="quote" className="size-3" /> Conversation
        </span>
        <span>{role}</span>
        {time && <span className="ml-auto rounded bg-zinc-100 px-1.5 py-0.5 font-mono tabular-nums text-zinc-700">{time}</span>}
      </div>
      <div className="mt-2 space-y-1.5 text-sm leading-relaxed">
        {before && <p className="line-clamp-2 text-zinc-400">{before.text}</p>}
        <p className="border-l-2 border-sky-500 pl-2.5 text-zinc-800">
          {at >= 0 ? (
            <>
              {text.slice(0, at)}
              <mark className="rounded bg-yellow-200 px-0.5 text-ink">{text.slice(at, at + entry.quote.length)}</mark>
              {text.slice(at + entry.quote.length)}
            </>
          ) : (
            <mark className="rounded bg-yellow-200 px-0.5 text-ink">{entry.quote}</mark>
          )}
        </p>
        {after && <p className="line-clamp-2 text-zinc-400">{after.text}</p>}
      </div>
      <FactChip label={entry.fact} />
    </div>
  );
}

function Photo({ entry, context }: { entry: Extract<Evidence, { type: "photo" }>; context: EvidenceContext }) {
  const photo = context.photos.get(entry.photoId);
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <button type="button" className="block w-full bg-zinc-100" onClick={() => context.openPhoto(entry.photoId)} aria-label="Open photo">
        <img src={photoUrl(context.visitId, entry.photoId, 900)} alt={photo?.caption ?? ""} loading="lazy" className="max-h-56 w-full object-cover" />
      </button>
      <div className="p-3">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-800 ring-1 ring-inset ring-zinc-300">
            <Icon name="image" className="size-3" /> Photo
          </span>
          <span className="truncate">{photo?.fileName}</span>
        </div>
        {photo?.caption && <p className="mt-2 text-sm leading-snug text-zinc-800">{photo.caption}</p>}
        {photo?.quality && !photo.quality.usable && (
          <p className="mt-1.5 flex items-start gap-1.5 text-sm text-amber-700">
            <Icon name="alert" className="mt-0.5" /> {photo.quality.note ?? "This photo is poor quality."}
          </p>
        )}
        <FactChip label={entry.fact} />
      </div>
    </div>
  );
}

const METHOD: Record<Extract<Evidence, { type: "measurement" }>["method"], string> = { photo_reference: "Measured in a photo", roof_data: "Roof data", manual: "Entered on site" };

/** A measurement: how it was taken, and the photo with the reference (amber) and the distance (green) drawn in. */
function Measured({ entry, context }: { entry: Extract<Evidence, { type: "measurement" }>; context: EvidenceContext }) {
  const photoId = entry.photoId;
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      {photoId && (
        <button type="button" className="relative block w-full bg-zinc-100" onClick={() => context.openPhoto(photoId)} aria-label="Open photo">
          <img src={photoUrl(context.visitId, photoId, 900)} alt="" loading="lazy" className="block w-full" />
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
            {[
              { line: entry.reference, colour: "#f59e0b" },
              { line: entry.line, colour: "#10b981" },
            ].map(({ line, colour }) => line && <line key={colour} x1={line.a.x * 1000} y1={line.a.y * 1000} x2={line.b.x * 1000} y2={line.b.y * 1000} stroke={colour} strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
          </svg>
        </button>
      )}
      <div className="p-3">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
            <Icon name="ruler" className="size-3" /> {METHOD[entry.method]}
          </span>
        </div>
        <p className="mt-2 text-sm leading-snug text-zinc-800">{entry.how}</p>
        {entry.url && (
          <a href={entry.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-ink underline-offset-2 hover:underline">
            <Icon name="link" /> Show the building on a map
          </a>
        )}
        <FactChip label={entry.fact} />
      </div>
    </div>
  );
}

/** Photo facts of the same photo are shown as one card with all their facts. */
export function EvidenceList({ evidence, context }: { evidence: Evidence[]; context: EvidenceContext }) {
  if (evidence.length === 0) return <p className="text-sm text-zinc-500">No evidence was found for this.</p>;
  const seenPhotos = new Set<string>();
  return (
    <ul className="space-y-3">
      {evidence.map((entry, index) => {
        if (entry.type === "photo") {
          if (seenPhotos.has(entry.photoId)) return null;
          seenPhotos.add(entry.photoId);
          const others = evidence.filter((other, otherIndex) => otherIndex > index && other.type === "photo" && other.photoId === entry.photoId);
          return (
            <li key={index}>
              <Photo entry={entry} context={context} />
              {others.length > 0 && (
                <div className="-mt-1 flex flex-wrap gap-1.5 px-3 pb-1">
                  {others.map((other, otherIndex) => (
                    <FactChip key={otherIndex} label={other.fact} />
                  ))}
                </div>
              )}
            </li>
          );
        }
        if (entry.type === "transcript") return <li key={index}><Quote entry={entry} context={context} /></li>;
        if (entry.type === "measurement") return <li key={index}><Measured entry={entry} context={context} /></li>;
        return (
          <li key={index} className="rounded-xl border border-zinc-200 bg-white p-3">
            <a href={entry.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink underline-offset-2 hover:underline">
              <Icon name="link" /> {entry.title ?? new URL(entry.url).hostname}
            </a>
            <FactChip label={entry.fact} />
          </li>
        );
      })}
    </ul>
  );
}
