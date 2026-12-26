// GENERATED from /shared/src — do not edit here. Run: node scripts/sync-shared.mjs

// Photos attached to notes. Both apps shrink a photo before uploading it, so
// the server never receives a full-resolution camera image.

// Longest side after shrinking, in pixels — enough to read a referral letter.
export const PHOTO_MAX_EDGE_PX = 1600;
// JPEG quality for the shrunk photo (0–1).
export const PHOTO_JPEG_QUALITY = 0.7;
// Most photos one note can carry.
export const NOTE_MAX_PHOTOS = 6;

// The note types that take photos.
export const NOTE_TYPES_WITH_PHOTOS = ['ADMISSION'];

// Width and height that fit inside PHOTO_MAX_EDGE_PX, keeping the shape.
export function fitPhotoSize(width: number, height: number, maxEdge: number = PHOTO_MAX_EDGE_PX): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

// The photo links a note may store: our own uploads only, at most NOTE_MAX_PHOTOS.
// Returns null when the list is not acceptable.
export function cleanNotePhotos(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > NOTE_MAX_PHOTOS) return null;
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string' || !/^\/uploads\/[\w.-]+$/.test(v)) return null;
    out.push(v);
  }
  return out;
}
