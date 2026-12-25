import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtDate, fmtTime, Patient } from '../../data/mockICU';
import { Card, CardHead } from '../../components/Card';
import { Pill } from '../../components/Pill';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import { Checkbox } from '../../components/Checkbox';
import { Chips, GroupLabel } from '../../components/Chips';
import { useT } from '../../i18n';
import * as api from '../../api/endpoints';
import { isNetworkError } from '../../api/client';
import { sendOrQueue } from '../../offline/queue';
import { LINE_TYPES, bundleDoneSince, lineDay, lineNeedsReview, lineType } from '../../shared/lines';
import { shiftWindowAt } from '../../shared/time';

// Lines, tubes and drains: what is in the patient, for how many days, and the
// care checklist for each one.

const pad = (n: number) => String(n).padStart(2, '0');
const dateStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeStr = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// "2026-11-20" + "14:30" → a local Date, or null when either part is not valid.
function parseLocal(date: string, time: string): Date | null {
  const d = date.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const t = time.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!d || !t) return null;
  const out = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), 0, 0);
  if (isNaN(out.getTime()) || Number(t[1]) > 23 || Number(t[2]) > 59) return null;
  if (out.getMonth() !== Number(d[2]) - 1) return null; // e.g. 31 February
  return out;
}

const REMOVAL_REASONS = ['lines.reason.notNeeded', 'lines.reason.infection', 'lines.reason.blocked', 'lines.reason.accidental', 'lines.reason.changed'];

function demoLines(patientId: string): api.RealLine[] {
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const nurse = { id: 'u3', name: 'Layla Nasser', role: 'NURSE' };
  return [
    { id: 'dl1', patientId, type: 'CVC', site: 'Right IJ', size: '7 Fr triple lumen', insertedAt: ago(8 * 24), notes: '', insertedBy: nurse, checks: [
      { id: 'dc1', lineId: 'dl1', items: { necessity: true, dressing: true, site: true, hub: true, tubing: true }, timestamp: ago(3), user: nurse },
    ] },
    { id: 'dl2', patientId, type: 'URINARY', site: '', size: '16 Fr', insertedAt: ago(30), notes: '', insertedBy: nurse, checks: [] },
    { id: 'dl3', patientId, type: 'ETT', site: 'Oral', size: '7.5 @ 22 cm', insertedAt: ago(30), notes: '', insertedBy: nurse, checks: [] },
  ];
}

export function LinesTab({ patient, userRole, reloadSignal }: { patient: Patient; userRole: string; reloadSignal?: number }) {
  const t = useTokens();
  const ICU = useICU();
  const { t: tr, lang } = useT();
  const live = ICU.mode === 'live';
  const pendingWrites = useICU(s => s.pendingWrites);

  const [lines, setLines] = useState<api.RealLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  // True when nothing could be loaded because there is no connection.
  const [neverLoaded, setNeverLoaded] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const typeLabel = (key: string) => { const ty = lineType(key); return lang === 'ar' ? ty.labelAr : ty.label; };

  const load = async () => {
    if (!live) { setLines(prev => prev.length ? prev : demoLines(patient.id)); setLoading(false); return; }
    setLoading(true);
    setLoadError('');
    try {
      setLines(await api.getLines(patient.id));
      setNeverLoaded(false);
    } catch (e) {
      // Offline: whatever was loaded before stays on screen (the banner explains).
      if (isNetworkError(e)) setNeverLoaded(prev => prev || lines.length === 0);
      else setLoadError((e as Error)?.message || tr('lines.loadFailed'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [patient.id, reloadSignal, live]);

  // When checklists saved offline have been sent, show the server's version.
  const lastPending = useRef(pendingWrites);
  useEffect(() => {
    if (live && pendingWrites < lastPending.current) load();
    lastPending.current = pendingWrites;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingWrites]);

  const replace = (line: api.RealLine) => setLines(prev => prev.map(l => l.id === line.id ? line : l));

  // ── Add a device ──
  const [showAdd, setShowAdd] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [aType, setAType] = useState<string>('CVC');
  const [aSite, setASite] = useState('');
  const [aSize, setASize] = useState('');
  const [aNotes, setANotes] = useState('');
  const [aDate, setADate] = useState(dateStr(new Date()));
  const [aTime, setATime] = useState(timeStr(new Date()));

  const openAdd = () => {
    const now = new Date();
    setAType('CVC'); setASite(''); setASize(''); setANotes('');
    setADate(dateStr(now)); setATime(timeStr(now));
    setShowAdd(true);
  };
  const shiftInserted = (days: number) => {
    const d = new Date(Date.now() - days * 24 * 3_600_000);
    setADate(dateStr(d));
    if (days === 0) setATime(timeStr(d));
  };

  const saveAdd = async () => {
    const insertedAt = parseLocal(aDate, aTime);
    if (!insertedAt) { ICU.pushToast({ tone: 'crit', msg: tr('lines.badDate') }); return; }
    if (insertedAt.getTime() > Date.now() + 5 * 60_000) { ICU.pushToast({ tone: 'crit', msg: tr('lines.futureDate') }); return; }
    setAddBusy(true);
    try {
      if (live) {
        const created = await api.addLine({
          patientId: patient.id, type: aType,
          site: aSite.trim() || undefined, size: aSize.trim() || undefined, notes: aNotes.trim() || undefined,
          insertedAt: insertedAt.toISOString(),
        });
        setLines(prev => [created, ...prev]);
      } else {
        setLines(prev => [{
          id: 'dl' + Date.now(), patientId: patient.id, type: aType, site: aSite, size: aSize, notes: aNotes,
          insertedAt: insertedAt.toISOString(), insertedBy: { id: ICU.user?.id || '', name: ICU.user?.name || '', role: userRole }, checks: [],
        }, ...prev]);
      }
      ICU.pushToast({ tone: 'ok', msg: tr('lines.added') });
      setShowAdd(false);
    } catch (e) {
      ICU.pushToast({ tone: 'crit', msg: isNetworkError(e) ? tr('common.needsConnection') : ((e as Error)?.message || tr('lines.saveFailed')) });
    } finally {
      setAddBusy(false);
    }
  };

  // ── Care-bundle checklist ──
  const [checkLine, setCheckLine] = useState<api.RealLine | null>(null);
  const [checkItems, setCheckItems] = useState<Record<string, boolean>>({});
  const [checkNotes, setCheckNotes] = useState('');
  const [checkBusy, setCheckBusy] = useState(false);

  const openCheck = (line: api.RealLine) => {
    setCheckLine(line);
    setCheckItems({});
    setCheckNotes('');
  };

  const saveCheck = async () => {
    if (!checkLine) return;
    const u = ICU.user;
    if (!u) return;
    const bundle = lineType(checkLine.type).bundle;
    const items: Record<string, boolean> = {};
    bundle.forEach(b => { items[b.key] = !!checkItems[b.key]; });
    const mine = { id: u.id, name: u.name, role: userRole };
    const localCheck = (suffix = ''): api.RealLineCheck => ({
      id: 'lc' + Date.now(), lineId: checkLine.id, items, notes: checkNotes.trim() || null,
      timestamp: new Date().toISOString(), user: { ...mine, name: `${u.name}${suffix}` },
    });
    setCheckBusy(true);
    try {
      if (live) {
        const res = await sendOrQueue<api.RealLine>({
          kind: 'lineCheck', path: `/lines/${checkLine.id}/checks`,
          body: { items, notes: checkNotes.trim() || undefined },
          label: `${typeLabel(checkLine.type)} — ${tr('lines.checklist')}`,
          patientId: patient.id, patientName: patient.name, userId: u.id,
        });
        if (res.queued) {
          // Shown straight away, marked as not sent yet.
          replace({ ...checkLine, checks: [localCheck(` · ${tr('offline.notSentYet')}`), ...checkLine.checks] });
          ICU.pushToast({ tone: 'warn', msg: tr('offline.keptOnPhone') });
        } else {
          if (res.result) replace(res.result);
          ICU.pushToast({ tone: 'ok', msg: tr('lines.checkSaved') });
        }
      } else {
        replace({ ...checkLine, checks: [localCheck(), ...checkLine.checks] });
        ICU.pushToast({ tone: 'ok', msg: `${tr('lines.checkSaved')} (${tr('linestab.demo', 'demo')})` });
      }
      setCheckLine(null);
    } catch (e) {
      ICU.pushToast({ tone: 'crit', msg: (e as Error)?.message || tr('lines.saveFailed') });
    } finally {
      setCheckBusy(false);
    }
  };

  // ── Remove a device ──
  const [removeLine, setRemoveLine] = useState<api.RealLine | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeBusy, setRemoveBusy] = useState(false);

  const saveRemove = async () => {
    if (!removeLine) return;
    setRemoveBusy(true);
    try {
      if (live) {
        replace(await api.removeLine(removeLine.id, { reason: removeReason.trim() || undefined }));
      } else {
        replace({ ...removeLine, removedAt: new Date().toISOString(), removalReason: removeReason, removedBy: { id: ICU.user?.id || '', name: ICU.user?.name || '', role: userRole } });
      }
      ICU.pushToast({ tone: 'ok', msg: tr('lines.removed') });
      setRemoveLine(null);
    } catch (e) {
      ICU.pushToast({ tone: 'crit', msg: isNetworkError(e) ? tr('common.needsConnection') : ((e as Error)?.message || tr('lines.saveFailed')) });
    } finally {
      setRemoveBusy(false);
    }
  };

  // ── Delete an entry made by mistake (doctors only) ──
  const [deleteLine, setDeleteLine] = useState<api.RealLine | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const canDelete = userRole === 'SENIOR' || userRole === 'RESIDENT';

  const confirmDelete = async () => {
    if (!deleteLine) return;
    setDeleteBusy(true);
    try {
      if (live) await api.deleteLine(deleteLine.id);
      setLines(prev => prev.filter(l => l.id !== deleteLine.id));
      ICU.pushToast({ tone: 'warn', msg: tr('lines.deleted') });
      setDeleteLine(null);
    } catch (e) {
      ICU.pushToast({ tone: 'crit', msg: isNetworkError(e) ? tr('common.needsConnection') : ((e as Error)?.message || tr('lines.saveFailed')) });
    } finally {
      setDeleteBusy(false);
    }
  };

  const inPlace = lines.filter(l => !l.removedAt);
  const removed = lines.filter(l => !!l.removedAt);
  const shiftStart = shiftWindowAt(new Date()).start;
  const dueChecks = inPlace.filter(l => !bundleDoneSince(l.checks, shiftStart)).length;

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{tr('lines.title')}</Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>
            {inPlace.length} {tr('lines.inPlace')}{dueChecks > 0 ? ` · ${dueChecks} ${tr('lines.checksDue')}` : ''}
          </Text>
        </View>
        <Button size="sm" variant="primary" icon="plus" onPress={openAdd}>{tr('btn.add')}</Button>
      </View>

      {loadError ? (
        <Card><Text style={{ fontSize: 12, color: t.critFg }}>{loadError}</Text></Card>
      ) : null}

      {loading && lines.length === 0 ? (
        <Card><ActivityIndicator color={t.accent} style={{ paddingVertical: 16 }} /></Card>
      ) : inPlace.length === 0 ? (
        <Card><Text style={{ textAlign: 'center', fontSize: 13, color: t.ink3, paddingVertical: 16 }}>
          {neverLoaded ? tr('common.needsConnection') : tr('lines.none')}
        </Text></Card>
      ) : (
        <View style={{ gap: 10 }}>
          {inPlace.map(line => {
            const day = lineDay(line);
            const review = lineNeedsReview(line);
            const last = line.checks[0];
            const done = bundleDoneSince(line.checks, shiftStart);
            const bundle = lineType(line.type).bundle;
            const open = expandedId === line.id;
            const missed = last ? bundle.filter(b => last.items && last.items[b.key] === false) : [];
            return (
              <Card key={line.id} style={{ padding: 14, borderColor: review ? t.warnLine : t.line }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                  <Text style={{ fontSize: 15, fontWeight: '600', color: t.ink }}>{typeLabel(line.type)}</Text>
                  <Pill tone={review ? 'warn' : 'accent'}>{tr('lines.day')} {day}</Pill>
                  {review && <Pill tone="warn">{tr('lines.reviewNeed')}</Pill>}
                </View>
                {(line.site || line.size) ? (
                  <Text style={{ fontSize: 12, color: t.ink2 }}>{[line.site, line.size].filter(Boolean).join(' · ')}</Text>
                ) : null}
                <Text style={{ fontSize: 11, color: t.ink3, marginTop: 2 }}>
                  {tr('lines.inserted')} {fmtDate(line.insertedAt)} {fmtTime(line.insertedAt)}{line.insertedBy?.name ? ` · ${line.insertedBy.name}` : ''}
                </Text>
                {line.notes ? <Text style={{ fontSize: 11, color: t.ink3, fontStyle: 'italic', marginTop: 2 }}>{line.notes}</Text> : null}

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  <Pill tone={done ? 'ok' : 'warn'}>{done ? tr('lines.checkedThisShift') : tr('lines.checkDue')}</Pill>
                  {last ? (
                    <Text style={{ fontSize: 11, color: t.ink3, flexShrink: 1 }} numberOfLines={1}>
                      {tr('lines.lastCheck')} {fmtDate(last.timestamp)} {fmtTime(last.timestamp)}{last.user?.name ? ` · ${last.user.name}` : ''}
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('lines.neverChecked')}</Text>
                  )}
                </View>
                {missed.length > 0 && (
                  <Text style={{ fontSize: 11, color: t.warnFg, marginTop: 4 }}>
                    {tr('lines.notMet')}: {missed.map(b => lang === 'ar' ? b.labelAr : b.label).join(' · ')}
                  </Text>
                )}

                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                  <Button size="xs" variant="success" icon="check" onPress={() => openCheck(line)}>{tr('lines.checklist')}</Button>
                  <Button size="xs" variant="outline" icon="clock" onPress={() => setExpandedId(open ? null : line.id)}>
                    {tr('lines.history')} · {line.checks.length}
                  </Button>
                  <Button size="xs" variant="outline" onPress={() => { setRemoveReason(''); setRemoveLine(line); }}>{tr('lines.remove')}</Button>
                  {canDelete && (
                    <Button size="xs" variant="ghost" icon="trash" color={t.sigHr} onPress={() => setDeleteLine(line)}>{tr('lines.delete')}</Button>
                  )}
                </View>

                {open && (
                  <View style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 6 }}>
                    {line.checks.length === 0
                      ? <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('lines.neverChecked')}</Text>
                      : line.checks.map(c => {
                        const ok = bundle.filter(b => c.items && c.items[b.key]).length;
                        return (
                          <View key={c.id} style={{ paddingVertical: 5 }}>
                            <Text style={{ fontSize: 11, color: t.ink2 }}>
                              {fmtDate(c.timestamp)} {fmtTime(c.timestamp)} · {ok}/{bundle.length} · {c.user?.name || '?'}
                            </Text>
                            {c.notes ? <Text style={{ fontSize: 11, color: t.ink3, fontStyle: 'italic' }}>{c.notes}</Text> : null}
                          </View>
                        );
                      })}
                  </View>
                )}
              </Card>
            );
          })}
        </View>
      )}

      {removed.length > 0 && (
        <Card tight>
          <CardHead title={tr('lines.removedTitle')} subtitle={`${removed.length}`} icon="clock" iconTone="muted"
            right={<Button size="xs" variant="outline" onPress={() => setShowRemoved(v => !v)}>{showRemoved ? tr('lines.hide') : tr('lines.show')}</Button>} />
          {showRemoved && removed.map(line => (
            <View key={line.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: t.ink2 }}>{typeLabel(line.type)}</Text>
                <Pill tone="muted">{lineDay(line)} {tr('lines.daysInPlace')}</Pill>
              </View>
              <Text style={{ fontSize: 11, color: t.ink3 }}>
                {[line.site, line.size].filter(Boolean).join(' · ')}{(line.site || line.size) ? ' · ' : ''}
                {fmtDate(line.insertedAt)} → {line.removedAt ? fmtDate(line.removedAt) : ''}
              </Text>
              {line.removalReason ? <Text style={{ fontSize: 11, color: t.ink3, fontStyle: 'italic' }}>{line.removalReason}</Text> : null}
            </View>
          ))}
        </Card>
      )}

      {/* Add a device */}
      <Sheet open={showAdd} onClose={() => !addBusy && setShowAdd(false)} title={tr('lines.addTitle')}
        footer={<>
          <Button variant="outline" onPress={() => setShowAdd(false)} disabled={addBusy}>{tr('btn.cancel')}</Button>
          <Button variant="primary" icon="check" onPress={saveAdd} loading={addBusy} disabled={addBusy}>{tr('btn.save')}</Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <View>
            <GroupLabel>{tr('lines.type')}</GroupLabel>
            <Chips allowClear={false} value={aType} onChange={(v) => v && setAType(v)}
              options={LINE_TYPES.map(ty => ({ value: ty.key, label: lang === 'ar' ? ty.labelAr : ty.label }))} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label={tr('lines.site')} value={aSite} onChangeText={setASite} placeholder={tr('lines.sitePlaceholder')} /></View>
            <View style={{ flex: 1 }}><Field label={tr('lines.size')} value={aSize} onChangeText={setASize} placeholder="7 Fr" /></View>
          </View>
          <View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1.3 }}><Field label={tr('lines.insertedDate')} value={aDate} onChangeText={setADate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" /></View>
              <View style={{ flex: 1 }}><Field label={tr('lines.insertedTime')} value={aTime} onChangeText={setATime} placeholder="HH:MM" keyboardType="numbers-and-punctuation" /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              {([[tr('lines.now'), 0], [`−1 ${tr('linestab.d', 'd')}`, 1], [`−2 ${tr('linestab.d', 'd')}`, 2], [`−3 ${tr('linestab.d', 'd')}`, 3], [`−7 ${tr('linestab.d', 'd')}`, 7]] as Array<[string, number]>).map(([label, days]) => (
                <Button key={label} size="xs" variant="outline" onPress={() => shiftInserted(days)}>{label}</Button>
              ))}
            </View>
          </View>
          <Field label={tr('lines.notes')} value={aNotes} onChangeText={setANotes} placeholder={tr('common.optional')} />
        </View>
      </Sheet>

      {/* Care-bundle checklist */}
      <Sheet open={!!checkLine} onClose={() => !checkBusy && setCheckLine(null)}
        title={checkLine ? `${typeLabel(checkLine.type)} — ${tr('lines.checklist')}` : ''}
        footer={<>
          <Button variant="outline" onPress={() => setCheckLine(null)} disabled={checkBusy}>{tr('btn.cancel')}</Button>
          <Button variant="success" icon="check" onPress={saveCheck} loading={checkBusy} disabled={checkBusy}>{tr('btn.save')}</Button>
        </>}
      >
        {checkLine && (
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 12, color: t.ink3 }}>{tr('lines.checklistHint')}</Text>
            {lineType(checkLine.type).bundle.map(b => (
              <View key={b.key} style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
                <Checkbox checked={!!checkItems[b.key]} onChange={(v) => setCheckItems(prev => ({ ...prev, [b.key]: v }))}>
                  {lang === 'ar' ? b.labelAr : b.label}
                </Checkbox>
              </View>
            ))}
            <Field label={tr('lines.notes')} value={checkNotes} onChangeText={setCheckNotes} placeholder={tr('common.optional')} />
          </View>
        )}
      </Sheet>

      {/* Remove a device */}
      <Sheet open={!!removeLine} onClose={() => !removeBusy && setRemoveLine(null)}
        title={removeLine ? `${tr('lines.remove')} — ${typeLabel(removeLine.type)}` : ''}
        footer={<>
          <Button variant="outline" onPress={() => setRemoveLine(null)} disabled={removeBusy}>{tr('btn.cancel')}</Button>
          <Button variant="danger" onPress={saveRemove} loading={removeBusy} disabled={removeBusy}>{tr('lines.confirmRemove')}</Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <View>
            <GroupLabel>{tr('lines.reason')}</GroupLabel>
            <Chips value={REMOVAL_REASONS.map(k => tr(k)).includes(removeReason) ? removeReason : null}
              onChange={(v) => setRemoveReason(v || '')}
              options={REMOVAL_REASONS.map(k => ({ value: tr(k), label: tr(k) }))} />
          </View>
          <Field label={tr('lines.reasonOther')} value={removeReason} onChangeText={setRemoveReason} placeholder={tr('common.optional')} />
        </View>
      </Sheet>

      {/* Delete an entry made by mistake */}
      <Sheet open={!!deleteLine} onClose={() => !deleteBusy && setDeleteLine(null)} title={tr('lines.deleteTitle')}
        footer={<>
          <Button variant="outline" onPress={() => setDeleteLine(null)} disabled={deleteBusy}>{tr('btn.cancel')}</Button>
          <Button variant="danger" icon="trash" onPress={confirmDelete} loading={deleteBusy} disabled={deleteBusy}>{tr('lines.delete')}</Button>
        </>}
      >
        <Text style={{ fontSize: 13, color: t.ink2 }}>
          {deleteLine ? `${typeLabel(deleteLine.type)} — ` : ''}{tr('lines.deleteWarning')}
        </Text>
      </Sheet>
    </View>
  );
}
