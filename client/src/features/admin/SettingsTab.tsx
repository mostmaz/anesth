import { useState } from 'react';
import { toast } from 'sonner';
import { ScanLine } from 'lucide-react';
import { useAppSettings } from '../../api/settingsApi';
import { useLang } from '../../i18n';

// Quick on/off switches for the whole unit. Only seniors see this tab.
export default function SettingsTab() {
    const { t } = useLang();
    const { settings, update } = useAppSettings();
    const [saving, setSaving] = useState(false);

    if (!settings) return <p className="text-sm text-slate-500">{t('settings.loading', 'Loading settings…')}</p>;

    const toggleScanMonitor = async () => {
        const next = !settings.scanMonitorEnabled;
        setSaving(true);
        try {
            await update({ scanMonitorEnabled: next });
            toast.success(next ? t('settings.scanOn', 'Scan monitor turned on') : t('settings.scanOff', 'Scan monitor turned off'));
        } catch (e: any) {
            toast.error(e?.message || t('settings.saveFailed', 'Could not save the setting'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="divide-y rounded-lg border">
            <div className="flex items-center gap-4 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100">
                    <ScanLine className="h-5 w-5 text-slate-600" />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">{t('settings.scanMonitor', 'Scan monitor')}</div>
                    <p className="text-sm text-slate-500">
                        {t('settings.scanMonitorDesc', 'Read vital signs from a photo of the bedside monitor (AI), in the Vitals tab.')}
                    </p>
                </div>
                <span className={`text-xs font-semibold ${settings.scanMonitorEnabled ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {settings.scanMonitorEnabled ? t('settings.on', 'On') : t('settings.off', 'Off')}
                </span>
                <button
                    type="button"
                    role="switch"
                    aria-checked={settings.scanMonitorEnabled}
                    aria-label={t('settings.scanMonitor', 'Scan monitor')}
                    disabled={saving}
                    onClick={toggleScanMonitor}
                    dir="ltr"
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${settings.scanMonitorEnabled ? 'bg-emerald-500' : 'bg-slate-300'}`}
                >
                    <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${settings.scanMonitorEnabled ? 'translate-x-[22px]' : 'translate-x-[2px]'}`} />
                </button>
            </div>
        </div>
    );
}
