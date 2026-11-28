import type { PhotoRecord } from "@onsite/shared";
import { useEffect, type ReactNode } from "react";
import { photoUrl } from "../api";
import { Icon } from "./Icon";

/** One photo, full screen, with what step 2 saw in it. */
export function Lightbox({ visitId, photo, photoId, onClose, actions }: { visitId: string; photoId: string; photo: PhotoRecord | undefined; onClose: () => void; actions?: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const problems = photo?.quality ? [photo.quality.blur && "blurry", photo.quality.dark && "dark", photo.quality.glare && "glare", photo.quality.obstruction && "partly covered"].filter(Boolean) : [];

  return (
    <div className="sheet-fade fixed inset-0 z-50 flex flex-col bg-slate-950/95 text-white" role="dialog" aria-modal="true" aria-label="Photo">
      <div className="flex items-center justify-between px-3 py-2">
        <p className="truncate px-1 text-sm text-slate-300">{photo?.fileName ?? photoId}</p>
        <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label="Close">
          <Icon name="x" className="size-6" />
        </button>
      </div>
      <button type="button" className="flex min-h-0 flex-1 items-center justify-center px-2" onClick={onClose}>
        <img src={photoUrl(visitId, photoId, 1600)} alt={photo?.caption ?? "Photo"} className="max-h-full max-w-full rounded-lg object-contain" />
      </button>
      <div className="space-y-2 px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {photo?.caption && <p className="text-sm leading-snug">{photo.caption}</p>}
        {photo?.quality && (!photo.quality.usable || problems.length > 0) && (
          <p className="flex items-start gap-1.5 text-sm text-amber-300">
            <Icon name="alert" className="mt-0.5 size-4" />
            <span>{photo.quality.note ?? `Photo quality: ${problems.join(", ")}.`}</span>
          </p>
        )}
        {photo && photo.readableText.length > 0 && (
          <p className="text-sm text-slate-300">
            Read from the photo: {photo.readableText.map((entry) => entry.text).join(" · ")}
          </p>
        )}
        {actions && <div className="flex flex-wrap gap-2 pt-1">{actions}</div>}
      </div>
    </div>
  );
}
