import { useTheme, type Accent } from '../../theme/ThemeProvider';
import { Sheet, Icon, SectionTitle } from '../icu';
import { useLang } from '../../i18n';

interface Props {
  open: boolean;
  onClose: () => void;
}

const ACCENTS: [Accent, string][] = [
  ['blue', '#2563eb'],
  ['teal', '#0d9488'],
  ['violet', '#7c3aed'],
  ['amber', '#d97706'],
];

export function TweaksDrawer({ open, onClose }: Props) {
  const { mode, setMode, shift, setShift, accent, setAccent, density, setDensity } = useTheme();
  const { t } = useLang();
  return (
    <Sheet open={open} onClose={onClose} title={t('nav.tweaks')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <SectionTitle>{t('tweaks.theme', 'Theme')}</SectionTitle>
        <div className="icu-tab-rail">
          <button type="button" className={`icu-tab ${mode === 'light' ? 'active' : ''}`} onClick={() => setMode('light')}>{t('tweaks.light', 'Light')}</button>
          <button type="button" className={`icu-tab ${mode === 'dark' ? 'active' : ''}`} onClick={() => setMode('dark')}>{t('tweaks.darkBedside', 'Dark · Bedside')}</button>
        </div>

        <SectionTitle>{t('tweaks.shiftTint', 'Shift tint')}</SectionTitle>
        <div className="icu-tab-rail">
          <button type="button" className={`icu-tab ${shift === 'day' ? 'active' : ''}`} onClick={() => setShift('day')}>☀ {t('tweaks.day', 'Day')}</button>
          <button type="button" className={`icu-tab ${shift === 'night' ? 'active' : ''}`} onClick={() => setShift('night')}>🌙 {t('tweaks.night', 'Night')}</button>
        </div>

        <SectionTitle>{t('tweaks.accent', 'Accent')}</SectionTitle>
        <div style={{ display: 'flex', gap: 10 }}>
          {ACCENTS.map(([a, color]) => (
            <button
              key={a}
              type="button"
              onClick={() => setAccent(a)}
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                background: color,
                border: `3px solid ${accent === a ? 'var(--ink)' : 'transparent'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
              aria-label={t(`tweaks.accent.${a}`, a)}
            >
              {accent === a && <Icon name="check" size={18} style={{ color: 'white' }} />}
            </button>
          ))}
        </div>

        <SectionTitle>{t('tweaks.density', 'Density')}</SectionTitle>
        <div className="icu-tab-rail">
          <button type="button" className={`icu-tab ${density === 'comfy' ? 'active' : ''}`} onClick={() => setDensity('comfy')}>{t('tweaks.comfy', 'Comfy')}</button>
          <button type="button" className={`icu-tab ${density === 'compact' ? 'active' : ''}`} onClick={() => setDensity('compact')}>{t('tweaks.compact', 'Compact')}</button>
        </div>

        <SectionTitle>{t('tweaks.about', 'About')}</SectionTitle>
        <p style={{ fontSize: 12, color: 'var(--ink-3)', margin: 0 }}>
          {t('tweaks.aboutText', 'Bedside-first redesign of the ICU Manager webapp. Preferences persist in localStorage.')}
        </p>
      </div>
    </Sheet>
  );
}
