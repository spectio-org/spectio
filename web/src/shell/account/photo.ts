// Getting a chosen file ready as a profile picture: a PNG, JPEG or WebP, cropped square and scaled
// to 256 px in the browser (which also drops its metadata), at most 1 MiB. The server checks the
// bytes again (`PUT /me/avatar`); this is for a clear message before the upload, and a small one.

export const PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const PHOTO_MAX_BYTES = 1048576;
export const PHOTO_SIDE = 256;

export class PhotoError extends Error {}

/** The blob to upload for `file`, or a `PhotoError` saying what is wrong with it. Where the browser
 * cannot decode or scale it (no canvas), the file itself goes, if it is small enough. */
export async function preparePhoto(file: File): Promise<Blob> {
  if (!PHOTO_TYPES.includes(file.type)) throw new PhotoError("Choose a PNG, JPEG or WebP image.");
  const scaled = await square(file).catch(() => null);
  const blob = scaled ?? file;
  if (blob.size > PHOTO_MAX_BYTES) throw new PhotoError("That photo is too large: the limit is 1 MB.");
  return blob;
}

async function square(file: File): Promise<Blob | null> {
  if (typeof createImageBitmap !== "function") return null;
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PHOTO_SIDE;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const side = Math.min(bitmap.width, bitmap.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
    const encode = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
    const webp = await encode("image/webp");
    const blob = webp && PHOTO_TYPES.includes(webp.type) ? webp : await encode("image/png");
    return blob && PHOTO_TYPES.includes(blob.type) ? blob : null;
  } finally {
    bitmap.close();
  }
}
