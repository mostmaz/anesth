
import { Router } from 'express';
import { requireRole } from '../middleware/auth';
import { LabImportService, labCredentials } from '../services/labImportService';
import { PrismaClient } from '@prisma/client';

const router = Router();
const labService = new LabImportService();
const prisma = new PrismaClient();

import { ocrService } from '../services/ocrService';

router.get('/patients', async (req, res) => {
    try {
        const { username, password } = labCredentials();
        const force = req.query.refresh === 'true';

        const patients = await labService.getPatients(username, password, force);
        res.json({ success: true, data: patients });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch patients', error: String(error) });
    }
});

// Manual Sync Trigger
router.post('/sync-all', requireRole('RESIDENT', 'SENIOR'), async (req, res) => {
    try {
        console.log("Manual Sync All triggered");
        const SYSTEM_USER_ID = req.user!.id;

        // Run in background using the new auto-sync logic
        labService.syncAllActivePatients(SYSTEM_USER_ID).catch(console.error);

        res.json({ success: true, message: `Sync started in background.` });
    } catch (error) {
        console.error("Error triggering sync:", error);
        res.status(500).json({ success: false, message: 'Failed to trigger sync' });
    }
});

router.post('/import', requireRole('RESIDENT', 'SENIOR'), async (req, res) => {
    try {
        const { patient } = req.body;
        if (!patient) return res.status(400).json({ success: false, message: 'Patient data required' });

        const { username, password } = labCredentials();

        // 1. Get Screenshot/File
        const { absolutePath, imageUrl } = await labService.importReport(username, password, patient);

        // 2. Analyze with AI
        const analysisResults = await ocrService.analyzeImage(absolutePath);

        res.json({ success: true, data: analysisResults, imageUrl });

    } catch (error) {
        console.error("Import Error:", error);
        res.status(500).json({ success: false, message: 'Failed to import report', error: String(error) });
    }
});

router.post('/sync', requireRole('RESIDENT', 'SENIOR'), async (req, res) => {
    try {
        const { patientId, mrn, name } = req.body;
        if (!patientId || !mrn) return res.status(400).json({ success: false, message: 'Patient ID and MRN required' });

        // Imported results are recorded under whoever asked for the import.
        const results = await labService.syncAndSavePatientLabs(mrn, patientId, req.user!.id, name);

        res.json({ success: true, count: results.length, data: results });

    } catch (error) {
        console.error("Sync Error:", error);
        res.status(500).json({ success: false, message: 'Failed to sync reports', error: String(error) });
    }
});

router.get('/last-sync', async (req, res) => {
    try {
        const lastSync = await (prisma as any).syncLog.findFirst({
            where: { type: 'LAB_SYNC' },
            orderBy: { startedAt: 'desc' }
        });
        res.json({ success: true, data: lastSync });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch last sync info', error: String(error) });
    }
});

export default router;
