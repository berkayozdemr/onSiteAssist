import { SlotPhotoUploadResultSchema, type SlotPhotoUploadResult } from "@onsite/shared";
import { api } from "../api";
import { toGray, type GrayFrame } from "./frame";

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot read camera frames.");
  return { canvas, context };
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not make a JPEG."))), "image/jpeg", quality),
  );
}

const ANALYSIS_LONG_SIDE = 240;
/** The checks look at the middle of the picture, where the outline is. */
const ANALYSIS_CROP = 0.8;

/** Reads small copies of the current video frame. One instance per open camera, so the canvases are reused. */
export function createFrameReader(video: HTMLVideoElement) {
  let analysis: ReturnType<typeof canvasOf> | null = null;
  const hasFrame = () => video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
  const scaled = (longSide: number) => {
    const scale = longSide / Math.max(video.videoWidth, video.videoHeight);
    return { width: Math.max(1, Math.round(video.videoWidth * scale)), height: Math.max(1, Math.round(video.videoHeight * scale)) };
  };
  return {
    hasFrame,
    /** A grayscale copy, 240 pixels on the long side, for the brightness and blur checks. */
    gray(): GrayFrame | null {
      if (!hasFrame()) return null;
      const { width, height } = scaled(ANALYSIS_LONG_SIDE);
      if (!analysis || analysis.canvas.width !== width || analysis.canvas.height !== height) analysis = canvasOf(width, height);
      const sw = video.videoWidth * ANALYSIS_CROP;
      const sh = video.videoHeight * ANALYSIS_CROP;
      analysis.context.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, width, height);
      return toGray(analysis.context.getImageData(0, 0, width, height).data, width, height);
    },
    /** A JPEG of the whole frame. Small for the Gemini hint, full size for the photo itself. */
    async jpeg(longSide: number | "full", quality: number): Promise<Blob> {
      if (!hasFrame()) throw new Error("The camera has no picture yet.");
      const size = longSide === "full" ? { width: video.videoWidth, height: video.videoHeight } : scaled(longSide);
      const { canvas, context } = canvasOf(size.width, size.height);
      context.drawImage(video, 0, 0, size.width, size.height);
      return toBlob(canvas, quality);
    },
  };
}

/** Uploads the photo to its slot. The server stores it and starts the partial re-run for the item. */
export function uploadSlotPhoto(target: { visitId: string; itemId: string; partId: string }, photo: Blob, signal?: AbortSignal): Promise<SlotPhotoUploadResult> {
  const form = new FormData();
  form.set("photo", photo, photo instanceof File ? photo.name : `camera-${Date.now()}.jpg`);
  const path = `/api/visits/${encodeURIComponent(target.visitId)}/items/${encodeURIComponent(target.itemId)}/parts/${encodeURIComponent(target.partId)}/photos`;
  return api(path, SlotPhotoUploadResultSchema, { method: "POST", body: form, signal });
}
