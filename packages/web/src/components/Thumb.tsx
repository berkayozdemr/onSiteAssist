import type { PhotoRecord } from "@onsite/shared";
import { photoUrl } from "../api";
import { Icon } from "./Icon";

/** A square photo thumbnail. A poor photo gets a small warning mark. */
export function Thumb({ visitId, photoId, photo, onClick, className = "size-16" }: { visitId: string; photoId: string; photo?: PhotoRecord; onClick?: () => void; className?: string }) {
  const poor = photo?.quality && !photo.quality.usable;
  return (
    <button type="button" onClick={onClick} className={`relative shrink-0 overflow-hidden rounded-lg bg-slate-200 ring-1 ring-slate-900/10 ${className}`} aria-label={photo?.caption ?? "Open photo"}>
      <img src={photoUrl(visitId, photoId, 320)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      {poor && (
        <span className="absolute right-0.5 top-0.5 rounded-full bg-amber-500 p-0.5 text-white shadow">
          <Icon name="alert" className="size-3" />
        </span>
      )}
    </button>
  );
}
