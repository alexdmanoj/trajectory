/**
 * The picture a person gives their account. It is cropped square and shrunk here in the browser, so only a small
 * copy (a few tens of kilobytes) is ever stored, and the file they chose never leaves the computer.
 */
export const AVATAR_SIZE = 192;
/** The longest picture text the database rules accept (see firestore.rules). */
export const AVATAR_LIMIT = 100_000;
export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const LARGEST_FILE = 20 * 1024 * 1024;

/** A picture this app made. Anything else found in storage or in the database is ignored. */
export const isAvatar = (v: unknown): v is string =>
  typeof v === 'string' && v.length < AVATAR_LIMIT && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v);

/** The biggest square from the middle of a w by h picture. */
export function squareCrop(w: number, h: number): { x: number; y: number; side: number } {
  const side = Math.min(w, h);
  return { x: (w - side) / 2, y: (h - side) / 2, side };
}

/** A reason worth showing as it is. */
export class AvatarError extends Error {}

/** Why a chosen file can't be used, or null if it can be tried. */
export function refuse(file: { type: string; size: number }): string | null {
  if (!AVATAR_TYPES.includes(file.type)) return 'Choose a PNG, JPG, WebP or GIF picture.';
  if (file.size > LARGEST_FILE) return 'That picture is over 20 MB. Choose a smaller one.';
  return null;
}

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' }); // phone photos stay the right way up
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function makeAvatar(file: File): Promise<string> {
  const no = refuse(file);
  if (no) throw new AvatarError(no);
  const unreadable = new AvatarError('That file couldn’t be opened as a picture.');
  const source = await decode(file).catch(() => { throw unreadable; });
  const { x, y, side } = squareCrop(source.width, source.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_SIZE;
  const g = canvas.getContext('2d');
  if (!g || !side) throw unreadable;
  g.fillStyle = '#fff'; // see-through parts become white
  g.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, x, y, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  // a browser that can't write WebP hands back a PNG, which the test turns down, so JPEG follows
  for (const [type, quality] of [['image/webp', 0.86], ['image/jpeg', 0.86], ['image/jpeg', 0.65]] as const) {
    const out = canvas.toDataURL(type, quality);
    if (isAvatar(out)) return out;
  }
  throw unreadable;
}
