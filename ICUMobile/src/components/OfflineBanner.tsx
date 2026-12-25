import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useTokens } from '../theme/ThemeContext';
import { useICU, fmtTime } from '../data/mockICU';
import { useT } from '../i18n';
import { Icon } from './Icon';

// Shown under the status bar while the server cannot be reached, or while
// entries charted offline are still waiting to be sent.
export function OfflineBanner() {
  const t = useTokens();
  const { t: tr } = useT();
  const offline = useICU(s => s.offline);
  const lastOnlineAt = useICU(s => s.lastOnlineAt);
  const pending = useICU(s => s.pendingWrites);
  const live = useICU(s => s.mode === 'live' && !!s.user);
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const s = useICU.getState();
      // A light request tells us whether the server is reachable again;
      // anything waiting is then sent.
      await s.loadOverdue();
      await s.flushQueue();
    } finally {
      setBusy(false);
    }
  };

  // While something is wrong, check again every 30 seconds.
  useEffect(() => {
    if (!live || (!offline && pending === 0)) return;
    const handle = setInterval(() => { retry(); }, 30_000);
    return () => clearInterval(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, offline, pending]);

  if (!live || (!offline && pending === 0)) return null;

  const bg = offline ? t.warnBg : t.infoBg;
  const fg = offline ? t.warnFg : t.infoFg;
  const line = offline ? t.warnLine : t.infoLine;
  const title = offline
    ? (lastOnlineAt ? `${tr('offline.showingFrom')} ${fmtTime(new Date(lastOnlineAt))}` : tr('offline.noConnection'))
    : tr('offline.sending');
  const waiting = pending > 0
    ? `${pending} ${pending === 1 ? tr('offline.entryWaiting') : tr('offline.entriesWaiting')}`
    : null;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: bg, borderBottomWidth: 1, borderBottomColor: line }}>
      <Icon name={offline ? 'alert' : 'clock'} size={16} color={fg} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 12, fontWeight: '700', color: fg }} numberOfLines={1}>{title}</Text>
        {waiting ? <Text style={{ fontSize: 11, color: fg }} numberOfLines={1}>{waiting}</Text> : null}
      </View>
      <Pressable onPress={retry} hitSlop={8} disabled={busy}
        style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: line, backgroundColor: t.surface, minWidth: 64, alignItems: 'center' }}>
        {busy
          ? <ActivityIndicator size="small" color={fg} />
          : <Text style={{ fontSize: 12, fontWeight: '700', color: t.ink2 }}>{pending > 0 && !offline ? tr('offline.sendNow') : tr('offline.retry')}</Text>}
      </Pressable>
    </View>
  );
}
