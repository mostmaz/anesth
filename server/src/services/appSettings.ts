import prisma from '../prisma';

// Unit-wide switches a senior can change in Admin → Settings.
export interface AppSettings {
    // "Scan monitor": read vitals from a photo of the bedside monitor (AI).
    scanMonitorEnabled: boolean;
}

// Used when a setting has never been saved.
const DEFAULTS: AppSettings = {
    scanMonitorEnabled: false,
};

const CACHE_MS = 30_000;
let cache: { at: number; settings: AppSettings } | null = null;

export async function getAppSettings(): Promise<AppSettings> {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.settings;
    const rows = await prisma.appSetting.findMany({ where: { key: { in: Object.keys(DEFAULTS) } } });
    const settings: AppSettings = { ...DEFAULTS };
    for (const row of rows) {
        if (row.key === 'scanMonitorEnabled' && typeof row.value === 'boolean') settings.scanMonitorEnabled = row.value;
    }
    cache = { at: Date.now(), settings };
    return settings;
}

export async function updateAppSettings(changes: Partial<AppSettings>, userId: string): Promise<AppSettings> {
    for (const [key, value] of Object.entries(changes)) {
        if (!(key in DEFAULTS) || value === undefined) continue;
        await prisma.appSetting.upsert({
            where: { key },
            create: { key, value, updatedById: userId },
            update: { value, updatedById: userId },
        });
    }
    cache = null;
    return getAppSettings();
}
