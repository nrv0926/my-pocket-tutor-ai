/**
 * Make a phone photo small enough to send, in the browser, before it goes
 * anywhere.
 *
 * A current phone photographs a page at 12 to 48 megapixels and 4 to 12 MB.
 * The model reads at most 2,576 pixels on the long edge and takes an image
 * of at most about 7 MB, so everything beyond that is upload time on a
 * kitchen-table connection and, past the limit, a refusal. Shrinking here
 * also means the full-size original never leaves the device.
 *
 * Browser only, and it must never be the reason an upload fails: anything
 * unexpected returns the original file untouched and lets the server decide.
 */

export const MAX_EDGE = 2576;
/** A photo already under this and within MAX_EDGE is sent as it is. */
const SMALL_ENOUGH_BYTES = 3 * 1024 * 1024;
const SHRINKABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The size to draw at. Never enlarges; keeps the proportions. */
export function targetSize(
  width: number,
  height: number,
  maxEdge = MAX_EDGE,
): { width: number; height: number; scaled: boolean } {
  const longest = Math.max(width, height);
  if (!(longest > 0) || longest <= maxEdge) return { width, height, scaled: false };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true,
  };
}

export async function shrinkImage(file: File): Promise<File> {
  if (!SHRINKABLE.has(file.type) || typeof createImageBitmap !== "function") return file;

  try {
    // "from-image" applies the EXIF rotation, so a portrait photo of a
    // report card does not arrive lying on its side.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const size = targetSize(bitmap.width, bitmap.height);
    if (!size.scaled && file.size <= SMALL_ENOUGH_BYTES) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    // JPEG has no transparency; a see-through PNG would otherwise go black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob || blob.size === 0 || blob.size >= file.size) return file;
    return new File([blob], "upload.jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
