import { describe, it, expect } from 'vitest';
import { cleanNotePhotos, fitPhotoSize, NOTE_MAX_PHOTOS, PHOTO_MAX_EDGE_PX } from '../src/photos';

describe('photo size', () => {
  it('shrinks the longest side to the limit and keeps the shape', () => {
    expect(fitPhotoSize(4032, 3024)).toEqual({ width: PHOTO_MAX_EDGE_PX, height: 1200 });
    expect(fitPhotoSize(3024, 4032)).toEqual({ width: 1200, height: PHOTO_MAX_EDGE_PX });
  });
  it('never enlarges a small photo', () => {
    expect(fitPhotoSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it('rejects empty sizes', () => {
    expect(fitPhotoSize(0, 100)).toEqual({ width: 0, height: 0 });
  });
});

describe('note photo links', () => {
  it('accepts our own uploads', () => {
    expect(cleanNotePhotos(['/uploads/files-1-2.jpg'])).toEqual(['/uploads/files-1-2.jpg']);
    expect(cleanNotePhotos(undefined)).toEqual([]);
  });
  it('refuses other links and too many photos', () => {
    expect(cleanNotePhotos(['https://example.com/a.jpg'])).toBeNull();
    expect(cleanNotePhotos(['/uploads/../server/.env'])).toBeNull();
    expect(cleanNotePhotos('/uploads/a.jpg')).toBeNull();
    expect(cleanNotePhotos(Array(NOTE_MAX_PHOTOS + 1).fill('/uploads/a.jpg'))).toBeNull();
  });
});
