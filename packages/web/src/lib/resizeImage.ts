/**
 * Shrinks a photo on the phone before upload, so 48 photos go through a weak on-site connection quickly.
 * 2048 pixels on the long side keeps meter numbers and nameplates readable. If anything fails, or the photo
 * is already small, the original file is sent unchanged.
 */
const MAX_SIDE = 2048;
const SKIP_BELOW_BYTES = 900 * 1024;

export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size < SKIP_BELOW_BYTES || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}
