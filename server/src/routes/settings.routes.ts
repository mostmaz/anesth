import { Router } from 'express';
import { requireRole } from '../middleware/auth';
import { BadRequest, sendError } from '../lib/validate';
import { getAppSettings, updateAppSettings } from '../services/appSettings';

const router = Router();

// Every signed-in user reads the switches (the apps hide what is turned off).
router.get('/', async (_req, res) => {
    try {
        res.json(await getAppSettings());
    } catch (error) {
        sendError(res, error, 'Failed to load settings');
    }
});

// Only a senior changes them.
router.put('/', requireRole('SENIOR'), async (req, res) => {
    try {
        const b = req.body || {};
        if (b.scanMonitorEnabled !== undefined && typeof b.scanMonitorEnabled !== 'boolean') {
            throw new BadRequest('scanMonitorEnabled must be true or false');
        }
        res.json(await updateAppSettings({ scanMonitorEnabled: b.scanMonitorEnabled }, req.user!.id));
    } catch (error) {
        sendError(res, error, 'Failed to save settings');
    }
});

export default router;
