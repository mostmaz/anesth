import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, ImagePlus, Loader2, X } from 'lucide-react';
import { compressImage } from '../../lib/compressImage';
import { NOTE_MAX_PHOTOS } from '../../shared/photos';
import { useLang } from '../../i18n';

export interface PickedPhoto {
    file: File;     // already shrunk, ready to upload
    preview: string; // object URL for the thumbnail
}

interface Props {
    photos: PickedPhoto[];
    onChange: (photos: PickedPhoto[]) => void;
    disabled?: boolean;
}

// Photos for a note: the camera (on phones and tablets), the gallery, or an image
// file on a computer. Each photo is shrunk before it is kept, so only the small
// copy is ever uploaded.
export function NotePhotosPicker({ photos, onChange, disabled }: Props) {
    const { t } = useLang();
    const cameraRef = useRef<HTMLInputElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const room = NOTE_MAX_PHOTOS - photos.length;

    // Free the thumbnails when the picker goes away.
    const latest = useRef(photos);
    latest.current = photos;
    useEffect(() => () => latest.current.forEach(p => URL.revokeObjectURL(p.preview)), []);

    const addFiles = async (list: FileList | null) => {
        const files = Array.from(list || []).filter(f => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
        if (!files.length) return;
        if (files.length > room) toast.error(`${t('notes.photoLimit', 'Up to')} ${NOTE_MAX_PHOTOS} ${t('notes.photosPerNote', 'photos per note')}`);
        setBusy(true);
        const added: PickedPhoto[] = [];
        for (const f of files.slice(0, Math.max(0, room))) {
            try {
                const small = await compressImage(f);
                added.push({ file: small, preview: URL.createObjectURL(small) });
            } catch (e: any) {
                toast.error(`${f.name}: ${e?.message || t('notes.photoUnreadable', 'could not read this photo')}`);
            }
        }
        setBusy(false);
        if (added.length) onChange([...photos, ...added]);
    };

    const remove = (i: number) => {
        URL.revokeObjectURL(photos[i].preview);
        onChange(photos.filter((_, j) => j !== i));
    };

    const totalKb = Math.round(photos.reduce((s, p) => s + p.file.size, 0) / 1024);

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="icu-btn icu-btn-outline icu-btn-sm" disabled={disabled || busy || room <= 0}
                    onClick={() => cameraRef.current?.click()}>
                    <Camera className="w-4 h-4" /> {t('notes.camera', 'Camera')}
                </button>
                <button type="button" className="icu-btn icu-btn-outline icu-btn-sm" disabled={disabled || busy || room <= 0}
                    onClick={() => fileRef.current?.click()}>
                    <ImagePlus className="w-4 h-4" /> {t('notes.galleryOrFile', 'Gallery / file')}
                </button>
                {busy && <span className="flex items-center gap-1 text-xs text-slate-500"><Loader2 className="w-3 h-3 animate-spin" /> {t('notes.compressing', 'Shrinking photo…')}</span>}
                {photos.length > 0 && !busy && (
                    <span className="text-xs text-slate-500">
                        {photos.length} / {NOTE_MAX_PHOTOS} · {totalKb >= 1024 ? `${(totalKb / 1024).toFixed(1)} MB` : `${totalKb} KB`}
                    </span>
                )}
            </div>
            {/* capture opens the camera on phones; computers show the file picker instead. */}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden
                onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <input ref={fileRef} type="file" accept="image/*" multiple hidden
                onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />

            {photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {photos.map((p, i) => (
                        <div key={p.preview} className="relative">
                            <img src={p.preview} alt="" className="h-20 w-20 rounded-md border object-cover" />
                            <button type="button" aria-label={t('notes.removePhoto', 'Remove photo')} disabled={disabled}
                                onClick={() => remove(i)}
                                className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-white shadow">
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
