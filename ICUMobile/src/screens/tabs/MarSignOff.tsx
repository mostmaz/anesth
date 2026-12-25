import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtDate, fmtTime, Patient } from '../../data/mockICU';
import { Card, CardHead } from '../../components/Card';
import { Pill } from '../../components/Pill';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import { Chips, GroupLabel } from '../../components/Chips';
import { useT } from '../../i18n';
import * as api from '../../api/endpoints';
import { ApiError, errorCode, isNetworkError } from '../../api/client';
import { previousShiftWindow, shiftWindowAt } from '../../shared/time';
import type { ShiftWindow } from '../../shared/time';

// Electronic end-of-shift MAR sign-off.
//
// The nurse reviews what was charted for the shift and confirms it with their
// own password. The server keeps a snapshot, so a later change to that period
// shows up as "changed since". The printed MAR is not affected.

const windowLabel = (w: { start: Date | string; end: Date | string }) =>
  `${fmtDate(w.start)} ${fmtTime(w.start)} – ${fmtTime(w.end)}`;

export function MarSignOffs({ patient, reloadSignal }: { patient: Patient; reloadSignal?: number }) {
  const t = useTokens();
  const ICU = useICU();
  const { t: tr } = useT();
  const live = ICU.mode === 'live';

  const [history, setHistory] = useState<api.RealSignOff[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [open, setOpen] = useState(false);
  const [which, setWhich] = useState<'current' | 'previous'>('current');
  const [preview, setPreview] = useState<{ items: api.SignOffItem[]; counts: api.SignOffCounts; contentHash: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The two shifts that can be signed: the one running now and the one before it.
  const shifts = useMemo(() => {
    const current = shiftWindowAt(new Date());
    return { current, previous: previousShiftWindow(current) };
    // Recomputed each time the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const shift: ShiftWindow = shifts[which];

  const loadHistory = async () => {
    if (!live) { setHistory([]); return; }
    setLoadingHistory(true);
    try {
      setHistory(await api.getSignOffs(patient.id));
    } catch (e) {
      if (!isNetworkError(e)) ICU.pushToast({ tone: 'crit', msg: (e as Error)?.message || tr('signoff.loadFailed') });
    } finally {
      setLoadingHistory(false);
    }
  };
  useEffect(() => { loadHistory(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [patient.id, reloadSignal]);

  const loadPreview = async (w: ShiftWindow) => {
    setPreview(null);
    setPreviewError('');
    setPreviewBusy(true);
    try {
      setPreview(await api.previewSignOff(patient.id, w.start.toISOString(), w.end.toISOString()));
    } catch (e) {
      setPreviewError(isNetworkError(e) ? tr('signoff.needsConnection') : ((e as Error)?.message || tr('signoff.loadFailed')));
    } finally {
      setPreviewBusy(false);
    }
  };

  const start = () => {
    if (!live) { ICU.pushToast({ tone: 'warn', msg: tr('common.liveOnly') }); return; }
    setWhich('current');
    setPassword('');
    setNote('');
    setError('');
    setOpen(true);
    loadPreview(shiftWindowAt(new Date()));
  };

  const pick = (v: 'current' | 'previous' | null) => {
    if (!v || v === which) return;
    setWhich(v);
    setError('');
    loadPreview(shifts[v]);
  };

  const sign = async () => {
    if (!preview || busy) return;
    if (!password) { setError(tr('signoff.enterPassword')); return; }
    setBusy(true);
    setError('');
    try {
      await api.signOffMar({
        patientId: patient.id,
        shiftType: shift.type,
        periodStart: shift.start.toISOString(),
        periodEnd: shift.end.toISOString(),
        password,
        contentHash: preview.contentHash,
        note: note.trim() || undefined,
      });
      ICU.pushToast({ tone: 'ok', msg: tr('signoff.done') });
      setOpen(false);
      setPassword('');
      loadHistory();
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 409 && errorCode(e) === 'CHANGED') {
        // Someone charted in this period while the list was open: show the new list.
        setError(tr('signoff.changedReview'));
        setPassword('');
        loadPreview(shift);
      } else if (status === 429) {
        setError(tr('signoff.tooManyTries'));
      } else if (status === 0) {
        setError(tr('signoff.needsConnection'));
      } else {
        // 400: wrong password or an invalid period — the server says which.
        setError((e as Error)?.message || tr('signoff.failed'));
      }
    } finally {
      setBusy(false);
    }
  };

  const statusTone = (s: string) => s === 'Given' ? 'ok' : (s === 'Paused' || s === 'Held' || s === 'Withheld') ? 'warn' : s === 'Resumed' ? 'info' : 'crit';

  return (
    <>
      <Card tight>
        <CardHead
          title={tr('signoff.title')}
          subtitle={history.length ? `${history.length} ${tr('signoff.recorded')}` : tr('signoff.none')}
          icon="check_circle"
          iconTone="ok"
          right={<Button size="xs" variant="primary" icon="check" onPress={start}>{tr('signoff.action')}</Button>}
        />
        {loadingHistory && history.length === 0
          ? <ActivityIndicator color={t.accent} style={{ paddingVertical: 8 }} />
          : history.slice(0, 6).map(s => (
            <View key={s.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.line, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Pill tone={s.shiftType === 'DAY' ? 'warn' : 'info'}>{s.shiftType === 'DAY' ? tr('shift.day') : tr('shift.night')}</Pill>
                <Text style={{ fontSize: 12, color: t.ink2, fontWeight: '600' }}>{windowLabel({ start: s.periodStart, end: s.periodEnd })}</Text>
                {s.changedSince && <Pill tone="crit">{tr('signoff.changedSince')}</Pill>}
              </View>
              <Text style={{ fontSize: 11, color: t.ink3 }}>
                {tr('signoff.signedBy')} {s.user?.name || '?'} · {fmtDate(s.signedAt)} {fmtTime(s.signedAt)}
                {s.counts ? ` · ${s.counts.total} ${tr('signoff.entries')}` : ''}
              </Text>
              {s.note ? <Text style={{ fontSize: 11, color: t.ink3, fontStyle: 'italic' }}>{s.note}</Text> : null}
            </View>
          ))}
      </Card>

      <Sheet
        open={open}
        onClose={() => !busy && setOpen(false)}
        title={tr('signoff.sheetTitle')}
        footer={<>
          <Button variant="outline" onPress={() => setOpen(false)} disabled={busy}>{tr('btn.cancel')}</Button>
          <Button variant="success" icon="check" onPress={sign} loading={busy} disabled={busy || previewBusy || !preview}>
            {tr('signoff.sign')}
          </Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <View>
            <GroupLabel>{tr('signoff.shift')}</GroupLabel>
            <Chips
              allowClear={false}
              value={which}
              onChange={pick}
              options={[
                { value: 'current', label: `${shifts.current.type === 'DAY' ? tr('shift.day') : tr('shift.night')} · ${tr('signoff.current')}` },
                { value: 'previous', label: `${shifts.previous.type === 'DAY' ? tr('shift.day') : tr('shift.night')} · ${tr('signoff.previous')}` },
              ]}
            />
            <Text style={{ fontSize: 11, color: t.ink3, marginTop: 6 }}>{windowLabel(shift)}</Text>
          </View>

          <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: 12, padding: 10, backgroundColor: t.surface2 }}>
            {previewBusy ? (
              <ActivityIndicator color={t.accent} style={{ paddingVertical: 12 }} />
            ) : previewError ? (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 12, color: t.critFg }}>{previewError}</Text>
                <Button size="xs" variant="outline" onPress={() => loadPreview(shift)}>{tr('offline.retry')}</Button>
              </View>
            ) : preview ? (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: t.ink }}>
                  {preview.counts.total} {tr('signoff.entries')}
                  {Object.entries(preview.counts.byStatus).map(([k, v]) => ` · ${v} ${k}`).join('')}
                </Text>
                {preview.items.length === 0
                  ? <Text style={{ fontSize: 12, color: t.ink3 }}>{tr('signoff.nothingCharted')}</Text>
                  : preview.items.map(i => (
                    <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, borderTopWidth: 1, borderTopColor: t.line }}>
                      <Text style={{ fontSize: 11, color: t.ink3, width: 42 }}>{fmtTime(i.timestamp)}</Text>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: t.ink }} numberOfLines={1}>{i.drug}</Text>
                        <Text style={{ fontSize: 10, color: t.ink3 }} numberOfLines={1}>{[i.dose, i.route, i.by].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <Pill tone={statusTone(i.status)}>{i.status}</Pill>
                    </View>
                  ))}
              </View>
            ) : null}
          </View>

          <Text style={{ fontSize: 12, color: t.ink2 }}>{tr('signoff.statement')}</Text>
          <Field label={tr('signoff.password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} />
          <Field label={tr('signoff.note')} value={note} onChangeText={setNote} placeholder={tr('common.optional')} />
          {error ? (
            <View style={{ padding: 10, borderRadius: 10, borderWidth: 1, borderColor: t.critLine, backgroundColor: t.critBg }}>
              <Text style={{ fontSize: 12, color: t.critFg }}>{error}</Text>
            </View>
          ) : null}
        </View>
      </Sheet>
    </>
  );
}
