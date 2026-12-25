import { useEffect, useState } from 'react';
import { apiClient } from './client';

// Unit-wide switches a senior sets in Admin → Settings.
export interface AppSettings {
    scanMonitorEnabled: boolean;
}

export const settingsApi = {
    get: () => apiClient.get<AppSettings>('/settings'),
    update: (changes: Partial<AppSettings>) => apiClient.put<AppSettings>('/settings', changes),
};

// One shared copy, so a change in Admin shows everywhere at once.
let current: AppSettings | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<(s: AppSettings) => void>();

function publish(settings: AppSettings) {
    current = settings;
    listeners.forEach(fn => fn(settings));
}

function load() {
    if (!loading) {
        loading = settingsApi.get()
            .then(publish)
            .catch(() => { /* keep features hidden until the server answers */ })
            .finally(() => { loading = null; });
    }
    return loading;
}

export function useAppSettings() {
    const [settings, setSettings] = useState<AppSettings | null>(current);
    useEffect(() => {
        listeners.add(setSettings);
        load();
        return () => { listeners.delete(setSettings); };
    }, []);
    const update = async (changes: Partial<AppSettings>) => publish(await settingsApi.update(changes));
    return { settings, update };
}
