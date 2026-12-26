import { fitPhotoSize, PHOTO_JPEG_QUALITY, PHOTO_MAX_EDGE_PX } from '../shared/photos';

// Shrinks a photo in the browser before it is uploaded: the longest side is cut
// to PHOTO_MAX_EDGE_PX and it is saved again as a JPEG. Saving it again also
// drops the photo's hidden details (such as the place it was taken).
export async function compressImage(file: File): Promise<File> {
    const image = await loadImage(file);
    const { width, height } = fitPhotoSize(image.width, image.height, PHOTO_MAX_EDGE_PX);
    if (!width || !height) throw new Error('This photo could not be read');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This photo could not be read');
    // JPEG has no transparency: paint a white background first (PNG screenshots).
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image.source, 0, 0, width, height);
    image.close();

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_JPEG_QUALITY));
    if (!blob) throw new Error('This photo could not be read');
    const base = (file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}

interface LoadedImage {
    source: CanvasImageSource;
    width: number;
    height: number;
    close: () => void;
}

// createImageBitmap turns phone photos the right way up; older browsers fall
// back to an <img>, which does the same in current versions.
async function loadImage(file: File): Promise<LoadedImage> {
    if (typeof createImageBitmap === 'function') {
        try {
            const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
            return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
        } catch {
            // fall through to <img>
        }
    }
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('This photo format cannot be read here — use a JPG or PNG'));
            el.src = url;
        });
        return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch (e) {
        URL.revokeObjectURL(url);
        throw e;
    }
}
