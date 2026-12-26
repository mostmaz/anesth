
import { useState, useEffect } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Textarea } from '../../components/ui/textarea';
import { notesApi, NoteType } from '../../api/notesApi';
import { useAuthStore } from '../../stores/authStore';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { uploadApi } from '../../api/uploadApi';
import { NOTE_TYPES_WITH_PHOTOS } from '../../shared/photos';
import { NotePhotosPicker, type PickedPhoto } from './NotePhotosPicker';

interface CreateNoteDialogProps {
    patientId: string;
    onNoteCreated: () => void;
}

const TEMPLATES: Record<NoteType, string> = {
    ADMISSION: "Chief Complaint:\n\nHPI:\n\nPMH:\n\nPlan:",
    PROGRESS: "Subjective:\n\nObjective:\n\nAssessment:\n\nPlan:",
    PROCEDURE: "Procedure:\nIndication:\nOperator:\nConsent:\nTechnique:\nComplications:\nResults:",
    DISCHARGE: "Diagnosis:\n\nHospital Course:\n\nDischarge Meds:\n\nFollow-up:",
    NURSING: "Shift Summary:\n\nSkin/Wound Care:\n\nLines/Drains:",
    CONSULT: "Reason for Consult:\n\nRecommendations:",
    EVENT: "Event:\n\nDetails:",
    ROUND: "", // rounds are written in the Rounds tab
    OTHER: ""
};

export default function CreateNoteDialog({ patientId, onNoteCreated }: CreateNoteDialogProps) {
    const { user } = useAuthStore();
    const [open, setOpen] = useState(false);
    const [type, setType] = useState<NoteType>('PROGRESS');
    const [title, setTitle] = useState('');
    const [content, setContent] = useState(TEMPLATES['PROGRESS']);
    const [photos, setPhotos] = useState<PickedPhoto[]>([]);
    const [saving, setSaving] = useState(false);
    const takesPhotos = NOTE_TYPES_WITH_PHOTOS.includes(type);

    const clearPhotos = () => {
        photos.forEach(p => URL.revokeObjectURL(p.preview));
        setPhotos([]);
    };

    useEffect(() => {
        if (open) {
            setContent(TEMPLATES[type] || "");
            setTitle("");
        } else {
            clearPhotos();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const handleTypeChange = (v: NoteType) => {
        setType(v);
        setContent(TEMPLATES[v] || "");
        if (!NOTE_TYPES_WITH_PHOTOS.includes(v)) clearPhotos();
    };

    const handleSubmit = async () => {
        if (!user) return;
        if (!title) {
            toast.error("Title is required");
            return;
        }

        setSaving(true);
        try {
            // Photos are already shrunk; the server takes up to 3 files per upload.
            const images: string[] = [];
            if (takesPhotos) {
                for (let i = 0; i < photos.length; i += 3) {
                    const uploaded = await uploadApi.uploadImages(photos.slice(i, i + 3).map(p => p.file));
                    images.push(...uploaded.map(u => u.url));
                }
            }
            await notesApi.create({
                patientId,
                authorId: user.id,
                type,
                title,
                content,
                ...(images.length ? { data: { images } } : {}),
            });
            toast.success("Note saved");
            setOpen(false);
            onNoteCreated();
            setTitle('');
            // Reset to default
            setType('PROGRESS');
        } catch (error: any) {
            toast.error(error?.message || "Failed to save note");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button className="gap-2 bg-blue-600 hover:bg-blue-700">
                    <Plus className="w-4 h-4" /> New Note
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[700px]">
                <DialogHeader>
                    <DialogTitle>New Clinical Note</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label>Type</Label>
                            <Select value={type} onValueChange={handleTypeChange}>
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ADMISSION">Admission Note</SelectItem>
                                    <SelectItem value="PROGRESS">Daily Progress Note</SelectItem>
                                    <SelectItem value="PROCEDURE">Procedure Note</SelectItem>
                                    <SelectItem value="NURSING">Nursing Note</SelectItem>
                                    <SelectItem value="CONSULT">Consultation</SelectItem>
                                    <SelectItem value="DISCHARGE">Discharge Summary</SelectItem>
                                    <SelectItem value="OTHER">Other</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label>Title</Label>
                            <Input
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="e.g., Daily Rounds, Central Line Insertion"
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label>Content</Label>
                        <Textarea
                            className="min-h-[300px] font-mono whitespace-pre-wrap"
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                        />
                    </div>

                    {takesPhotos && (
                        <div className="space-y-2">
                            <Label>Photos</Label>
                            <NotePhotosPicker photos={photos} onChange={setPhotos} disabled={saving} />
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
                    <Button onClick={handleSubmit} disabled={saving}>{saving ? 'Saving…' : 'Save Note'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
