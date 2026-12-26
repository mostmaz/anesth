
import { Router } from 'express';
import prisma from '../prisma';
import { cleanNotePhotos, NOTE_MAX_PHOTOS, NOTE_TYPES_WITH_PHOTOS } from '../shared/photos';
import { notifyPatient, recipientsFor } from '../services/pushService';
import { broadcastNotification } from './notifications.routes';

const router = Router();

const NOTE_TYPES = ['ADMISSION', 'PROGRESS', 'PROCEDURE', 'DISCHARGE', 'NURSING', 'CONSULT', 'EVENT', 'ROUND', 'OTHER'];

// Global recent-events feed (across all patients) for the dashboard.
// Declared before /:patientId so the two-segment path matches first.
router.get('/feed/events', async (req, res) => {
    try {
        const events = await prisma.clinicalNote.findMany({
            where: { type: 'EVENT' },
            orderBy: { createdAt: 'desc' },
            take: 40,
            include: {
                author: { select: { name: true, role: true } },
                patient: { select: { id: true, name: true } }
            }
        });
        res.json(events);
    } catch (error) {
        console.error('Error fetching events feed:', error);
        res.status(500).json({ error: 'Failed to fetch events feed' });
    }
});

// Get Notes for a Patient
router.get('/:patientId', async (req, res) => {
    try {
        const { patientId } = req.params;
        const { type } = req.query;

        const where: any = { patientId };
        if (type) where.type = type;

        const notes = await prisma.clinicalNote.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            include: {
                author: { select: { name: true, role: true } }
            }
        });
        res.json(notes);
    } catch (error) {
        console.error('Error fetching notes:', error);
        res.status(500).json({ error: 'Failed to fetch notes' });
    }
});

// Create Note
router.post('/', async (req, res) => {
    try {
        const { patientId, type, title, content, data } = req.body;
        if (!patientId || !type || !title) {
            return res.status(400).json({ error: 'Patient, type and title are required' });
        }
        if (!NOTE_TYPES.includes(type)) {
            return res.status(400).json({ error: 'Unknown note type' });
        }
        // The discharge summary is a doctor's document.
        if (type === 'DISCHARGE' && req.user!.role === 'NURSE') {
            return res.status(403).json({ error: 'Only a doctor can write the discharge summary' });
        }

        // Photos (admission notes): links to our own uploads only.
        const noteData = data && typeof data === 'object' && !Array.isArray(data) ? { ...data } : {};
        if (noteData.images !== undefined) {
            const images = cleanNotePhotos(noteData.images);
            if (images === null) {
                return res.status(400).json({ error: `Up to ${NOTE_MAX_PHOTOS} photos, uploaded to this system` });
            }
            if (images.length && !NOTE_TYPES_WITH_PHOTOS.includes(type)) {
                return res.status(400).json({ error: 'Photos can be added to admission notes only' });
            }
            noteData.images = images;
        }

        const note = await prisma.clinicalNote.create({
            data: {
                patientId,
                authorId: req.user!.id,
                type,
                title,
                content,
                data: noteData
            },
            include: {
                author: { select: { name: true, role: true } }
            }
        });

        // Events are alert-worthy: broadcast + push to every device.
        if (type === 'EVENT') {
            const ep = await prisma.patient.findUnique({ where: { id: patientId }, select: { name: true } });
            const sev = (data && data.severity) ? String(data.severity).toUpperCase() : 'EVENT';
            // An event concerns the patient's team: the bedside nurse(s) and the doctors.
            broadcastNotification('new_event', {
                _to: await recipientsFor(patientId, 'team'),
                patientId, patientName: ep?.name, title, severity: data?.severity,
                message: `${title} — ${ep?.name || 'patient'}`
            });
            notifyPatient(patientId, 'team', `${sev}: ${title}`, `${ep?.name || 'Patient'}${content ? ` — ${content}` : ''}`, { type: 'event' });
        }

        res.status(201).json(note);
    } catch (error) {
        console.error('Error creating note:', error);
        res.status(500).json({ error: 'Failed to create note' });
    }
});

export default router;
