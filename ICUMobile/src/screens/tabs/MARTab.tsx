import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Linking } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtTime, Patient, Medication } from '../../data/mockICU';
import { Card } from '../../components/Card';
import { Pill } from '../../components/Pill';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import {
  COMMON_ICU_DRUGS, DRUG_ROUTES, DRUG_FREQUENCIES, freqDisplay, freqTimesPerDay, doseSchedule, firstGivenAt,
  asDosing, overdueDose, isInfusionPaused, formatMinutes, dosePerKg,
} from '../../data/drugs';
import * as api from '../../api/endpoints';
import { getFileUrl } from '../../api/config';
import { Checkbox } from '../../components/Checkbox';
import { useT } from '../../i18n';
import { allergyWarnings } from '../../shared/allergy';
import { MarSignOffs } from './MarSignOff';

const LATE_ENTRY_MS = 30 * 60_000;

const sameDay = (d: Date | string) => new Date(d).toDateString() === new Date().toDateString();

export function MARTab({ patient, userRole, reloadSignal }: { patient: Patient; userRole: string; reloadSignal?: number }) {
  const t = useTokens();
  const ICU = useICU();
  const { t: tr, ago } = useT();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [administeringId, setAdministeringId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [printBusy, setPrintBusy] = useState(false);

  // ── Print MAR → 7-day grid (matches web app) → host HTML → open in browser ──
  const handlePrintMAR = async () => {
    setPrintBusy(true);
    try {
      const nurse = ICU.users.find(u => u.id === patient.assignedNurseId)?.name || '';
      const html = buildMARReportHtml(patient, patient.medications, nurse);
      const hosted = await api.hostReport(html, `mar-${patient.mrn || patient.id}`);
      await Linking.openURL(getFileUrl(hosted.url));
      ICU.pushToast({ tone: 'info', msg: tr('martab.openedMar', 'Opened MAR — tap ⋮ → Print → Save as PDF') });
    } catch (e: any) {
      ICU.pushToast({ tone: 'crit', msg: e?.message || tr('vitaltab.printFailed', 'Print failed') });
    } finally {
      setPrintBusy(false);
    }
  };

  // Administer state
  const [adminDose, setAdminDose] = useState('');
  const [adminRate, setAdminRate] = useState('');
  const [adminDilution, setAdminDilution] = useState('');
  const [adminTime, setAdminTime] = useState(''); // "HH:MM" — actual give time, back-datable for late entries
  const [adminBusy, setAdminBusy] = useState(false);

  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const shiftHHMM = (minutes: number) => hhmm(new Date(Date.now() - minutes * 60 * 1000));
  // "HH:MM" → ISO. Assumes today; if in the future (23:50 charted 00:10) roll back a day.
  const timeToISO = (v: string): string | undefined => {
    const m2 = v.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m2) return undefined;
    const h = Number(m2[1]), mi = Number(m2[2]);
    if (h > 23 || mi > 59) return undefined;
    const d = new Date();
    d.setHours(h, mi, 0, 0);
    if (d.getTime() > Date.now() + 5 * 60 * 1000) d.setDate(d.getDate() - 1);
    return d.toISOString();
  };

  // Edit-medication state (SENIOR only)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [eDose, setEDose] = useState('');
  const [eRoute, setERoute] = useState('IV');
  const [eFreq, setEFreq] = useState('OD (Once Daily)');
  const [eRate, setERate] = useState('');
  const [eInstructions, setEInstructions] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const openEdit = (id: string) => {
    const m = patient.medications.find(x => x.id === id);
    if (!m) return;
    setEDose(m.dose && m.dose !== '—' ? m.dose : '');
    setERoute(m.route || 'IV');
    setEFreq(m.freq || 'OD (Once Daily)');
    setERate(m.rate && m.rate !== '—' ? String(m.rate) : '');
    setEInstructions('');
    setEditingId(id);
  };

  // Add-medication form state
  const [aName, setAName] = useState('');
  const [aDose, setADose] = useState('');
  const [aRoute, setARoute] = useState('IV');
  const [aFreq, setAFreq] = useState('OD (Once Daily)');
  const [aRate, setARate] = useState('');
  const [aDilution, setADilution] = useState('');
  const [aDuration, setADuration] = useState('');
  const [aInstructions, setAInstructions] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  // IV fluids are prescribed without a dose (same option as the web app).
  const [aFluid, setAFluid] = useState(false);
  // The prescriber must tick this before a drug that matches an allergy can be saved.
  const [allergyReviewed, setAllergyReviewed] = useState(false);

  // Recorded allergies that this drug matches (same substance, same family, or
  // a family known to cross-react). A prompt to check — never a silent block.
  const allergyHits = useMemo(() => allergyWarnings(aName, patient.allergies), [aName, patient.allergies]);
  const allergySerious = allergyHits.some(w => w.level !== 'cross');
  const perKg = aFluid ? null : dosePerKg(aDose, patient.weightKg);

  const suggestions = useMemo(() => {
    const q = aName.toLowerCase().trim();
    if (!q) return COMMON_ICU_DRUGS.slice(0, 8);
    return COMMON_ICU_DRUGS.filter(d => d.name.toLowerCase().includes(q)).slice(0, 8);
  }, [aName]);

  const resetAdd = () => {
    setAName(''); setADose(''); setARoute('IV'); setAFreq('OD (Once Daily)');
    setARate(''); setADilution(''); setADuration(''); setAInstructions('');
    setAFluid(false);
    setAllergyReviewed(false);
  };

  const openAdminister = (id: string) => {
    const m = patient.medications.find(x => x.id === id);
    setAdminDose(m?.dose && m.dose !== '—' ? m.dose : '');
    setAdminRate(m?.rate && m.rate !== '—' ? String(m.rate).replace(/[^0-9.]/g, '') : '');
    // Pre-fill dilution volume from the prescribed dilution if it's a plain number (ml).
    const presetDil = m?.dilution && m.dilution !== '—' ? String(m.dilution).match(/[\d.]+/)?.[0] : '';
    setAdminDilution(presetDil || '');
    setAdminTime(hhmm(new Date()));
    setAdministeringId(id);
  };

  // Infusion pause/resume — charted as a "Paused" / "Resumed" entry; the state
  // is whatever the newest entry says (older records used Held + "Paused").
  const isInfPaused = (m: Medication) => isInfusionPaused(asDosing(m));
  const [pausingId, setPausingId] = useState<string | null>(null);
  const togglePauseInfusion = async (m: Medication) => {
    if (pausingId) return;
    const paused = isInfPaused(m);
    setPausingId(m.id);
    try {
      if (ICU.mode === 'live') {
        const outcome = await ICU.administerMedLive(patient.id, m.id, undefined, undefined, undefined, paused ? 'Resumed' : 'Paused');
        if (outcome === 'saved') ICU.pushToast({ tone: 'ok', msg: `${m.name} ${paused ? tr('mar.resumed') : tr('mar.paused')}` });
      } else {
        m.history.unshift({ id: 'h' + Date.now(), t: new Date(), status: paused ? 'Resumed' : 'Paused', by: ICU.user?.name || '', dose: '' });
        ICU.pushToast({ tone: 'ok', msg: `${m.name} ${paused ? tr('mar.resumed') : tr('mar.paused')}` });
        ICU.bump();
      }
    } finally {
      setPausingId(null);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{tr('martab.title', 'Medication Record')}</Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>
            {patient.medications.filter(m => m.active).length} {tr('martab.activeCount', 'active')} · {patient.medications.length} {tr('martab.totalCount', 'total')}
          </Text>
        </View>
        <Button size="icon-sm" variant="outline" icon="printer" loading={printBusy} onPress={handlePrintMAR} />
        {(userRole === 'SENIOR' || userRole === 'RESIDENT') && (
          <Button size="sm" variant="primary" icon="plus" onPress={() => { resetAdd(); setShowAdd(true); }}>{tr('btn.add', 'Add')}</Button>
        )}
      </View>

      {patient.medications.length === 0
        ? <Card><Text style={{ textAlign: 'center', fontSize: 13, color: t.ink3, paddingVertical: 16 }}>{tr('martab.noMeds', 'No medications prescribed.')}</Text></Card>
        : <View style={{ gap: 10 }}>
            {patient.medications.map(m => {
              const overdue = m.days > m.duration;
              const isInfusion = m.route === 'Infusion' || m.freq === 'Infusion';
              const stripeColor = !m.active ? t.ink3 : overdue ? t.sigHr : isInfusion ? t.accent : t.sigRr;
              return (
                <Card key={m.id} style={{
                  padding: 0, overflow: 'hidden',
                  borderColor: m.active ? t.line : t.ink4,
                  opacity: m.active ? 1 : 0.65,
                }}>
                  <View style={{ flexDirection: 'row', padding: 14, gap: 12 }}>
                    <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 4, backgroundColor: stripeColor }} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                        <Text style={{ fontSize: 15, fontWeight: '600', color: t.ink }}>{m.name}</Text>
                        <Pill tone={m.active ? 'ok' : 'muted'}>{m.active ? tr('martab.active', 'Active') : tr('martab.discontinued', 'Discontinued')}</Pill>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        <Pill tone="accent">{m.route}</Pill>
                        {isInfPaused(m) && <Pill tone="warn">⏸ {tr('mar.pausedBadge')}</Pill>}
                        {(() => {
                          // A scheduled dose that has not been charted (given, held or not given).
                          const late = overdueDose(asDosing(m));
                          if (!late) return null;
                          return (
                            <Pill tone="crit">
                              {late.firstDose
                                ? `${tr('mar.firstDoseDue')} · ${formatMinutes(late.overdueMinutes)}`
                                : `${tr('mar.overdue')} ${formatMinutes(late.overdueMinutes)} · ${tr('mar.due')} ${fmtTime(late.dueAt)}`}
                            </Pill>
                          );
                        })()}
                        <Pill tone="muted">{freqDisplay(m.freq)}</Pill>
                        <Pill tone={overdue ? 'crit' : 'muted'}>D{m.days} / {m.duration}</Pill>
                        {m.active && (() => {
                          const n = freqTimesPerDay(m.freq);
                          if (!n) return null; // infusion / PRN — no fixed daily count
                          // Anchor the schedule on the first actual dose given; before any
                          // dose is charted, preview from the prescription time.
                          const anchor = firstGivenAt(m.history) || m.startedAt;
                          const notYetStarted = !firstGivenAt(m.history);
                          const times = doseSchedule(anchor, m.freq);
                          const givenToday = (m.history || []).filter(h => h.status === 'Given' && sameDay(h.t)).length;
                          return (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
                              {times.map((tm, i) => {
                                const done = i < givenToday;
                                return (
                                  <View key={i} style={{ paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5, borderWidth: 1, borderStyle: (!done && notYetStarted) ? 'dashed' : 'solid', borderColor: done ? '#16a34a' : t.line2, backgroundColor: done ? '#16a34a' : 'transparent' }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: done ? '#ffffff' : (notYetStarted ? t.ink4 : t.ink3) }}>{tm}</Text>
                                  </View>
                                );
                              })}
                            </View>
                          );
                        })()}
                      </View>
                      <Text style={{ fontSize: 12, color: t.ink2 }}>
                        <Text style={{ fontWeight: '700' }}>{m.dose}</Text>
                        {m.dilution !== '—' ? ` · ${m.dilution}` : ''}
                        {m.rate !== '—' ? ` · ${m.rate}` : ''}
                      </Text>
                      {(() => {
                        // The newest entry may be a pause or a held dose, so look for the last one given.
                        const lastGiven = m.history.find(h => h.status === 'Given');
                        if (!lastGiven) return null;
                        return (
                          <Text style={{ fontSize: 11, color: t.ink3, marginTop: 6 }}>
                            {tr('martab.lastGiven', 'Last given')} <Text style={{ fontWeight: '700', color: t.ink2 }}>{ago(lastGiven.t)}</Text> {tr('martab.by', 'by')} {lastGiven.by}
                          </Text>
                        );
                      })()}
                    </View>
                  </View>
                  {m.active && (
                    <View style={{ flexDirection: 'row', gap: 6, padding: 14, paddingTop: 0, flexWrap: 'wrap' }}>
                      <Button size="xs" variant="success" icon="check" onPress={() => openAdminister(m.id)}>{isInfusion ? tr('btn.startInfusion', 'Start Infusion') : tr('btn.administer', 'Administer')}</Button>
                      {isInfusion && (
                        <Button size="xs" variant="outline" disabled={pausingId === m.id} loading={pausingId === m.id} onPress={() => togglePauseInfusion(m)}>
                          {isInfPaused(m) ? `▶ ${tr('mar.resume')}` : `⏸ ${tr('mar.pause')}`}
                        </Button>
                      )}
                      <Button size="xs" variant="outline" icon="clock" onPress={() => setExpandedId(expandedId === m.id ? null : m.id)}>
                        {tr('martab.history', 'History')} · {m.history.length}
                      </Button>
                      {userRole === 'SENIOR' && (
                        <Button size="xs" variant="outline" icon="edit" onPress={() => openEdit(m.id)}>{tr('martab.edit', 'Edit')}</Button>
                      )}
                      {(userRole === 'SENIOR' || userRole === 'RESIDENT') && (
                        <Button size="xs" variant="ghost" icon="x" color={t.sigHr} onPress={async () => {
                          if (ICU.mode === 'live') {
                            await ICU.discontinueMedLive(patient.id, m.id);
                          } else {
                            m.active = false;
                            ICU.pushToast({ tone: 'warn', msg: `${m.name} ${tr('martab.discontinuedToast', 'discontinued')}` });
                            ICU.bump();
                          }
                        }}>{tr('martab.stop', 'Stop')}</Button>
                      )}
                    </View>
                  )}
                  {expandedId === m.id && m.history.length > 0 && (
                    <View style={{ backgroundColor: t.surface2, borderTopWidth: 1, borderTopColor: t.line, paddingHorizontal: 14, paddingVertical: 8 }}>
                      {m.history.map(h => (
                        <View key={h.id} style={[styles.histRow, { borderBottomColor: t.line }]}>
                          <Text style={{ fontSize: 11, color: t.ink3, width: 60 }}>{fmtTime(h.t)}</Text>
                          <Text style={{ fontSize: 11, fontWeight: '500', color: t.ink, width: 70 }}>{h.dose}</Text>
                          <Pill tone={h.status === 'Given' ? 'ok' : (h.status === 'Missed' || h.status === 'NotGiven') ? 'crit' : h.status === 'Resumed' ? 'info' : 'warn'}>{tr(`martab.st.${h.status}`, h.status)}</Pill>
                          {h.chartedAt && (new Date(h.chartedAt).getTime() - new Date(h.t).getTime() > LATE_ENTRY_MS) && (
                            <Pill tone="warn">{tr('mar.lateEntry')} · {fmtTime(h.chartedAt)}</Pill>
                          )}
                          <Text style={{ fontSize: 11, color: t.ink3, marginLeft: 'auto' }}>{h.by}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </Card>
              );
            })}
          </View>
      }

      {/* End-of-shift sign-off (the printed MAR is unchanged) */}
      <MarSignOffs patient={patient} reloadSignal={reloadSignal} />

      {/* Administer sheet */}
      <Sheet open={!!administeringId} onClose={() => !adminBusy && setAdministeringId(null)} title={(patient.medications.find(x => x.id === administeringId)?.route === 'Infusion') ? tr('martab.startInfusionTitle', 'Start infusion') : tr('martab.administerTitle', 'Administer medication')}
        footer={<>
          <Button variant="outline" onPress={() => setAdministeringId(null)} disabled={adminBusy}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="success" icon="check" loading={adminBusy} disabled={adminBusy} onPress={async () => {
            const m = patient.medications.find(x => x.id === administeringId);
            if (!m) { setAdministeringId(null); return; }
            const sedation = m.route === 'Infusion' || m.freq === 'Infusion';
            if (sedation) {
              const rate = Number(String(adminRate).replace(/[^0-9.]/g, ''));
              if (!Number.isFinite(rate) || rate <= 0) {
                ICU.pushToast({ tone: 'crit', msg: tr('martab.enterRate', 'Enter the infusion rate (ml/hr)') });
                return;
              }
            }
            const recordedDose = sedation ? `${adminRate} ml/hr` : (adminDose || m.dose);
            // IV drugs: the dilution volume (ml) entered here is sent so the server records
            // it as an I/O intake. Non-IV routes don't contribute a fluid volume.
            const dilutionToSend = (!sedation && m.route === 'IV') ? adminDilution.trim() : undefined;
            setAdminBusy(true);
            try {
              if (ICU.mode === 'live') {
                const outcome = await ICU.administerMedLive(patient.id, m.id, recordedDose, dilutionToSend || undefined, timeToISO(adminTime));
                // Not saved (the reason was shown): keep the sheet so nothing has to be retyped.
                if (outcome === 'failed') return;
              } else {
                m.history.unshift({ id: 'h' + Date.now(), t: new Date(), status: 'Given', by: ICU.user!.name, dose: recordedDose });
                ICU.pushToast({ tone: 'ok', msg: tr('martab.administered', 'Medication administered') });
                ICU.bump();
              }
              setAdministeringId(null);
            } finally {
              setAdminBusy(false);
            }
          }}>{tr('btn.confirm', 'Confirm')}</Button>
        </>}
      >
        {administeringId && (() => {
          const m = patient.medications.find(x => x.id === administeringId)!;
          const sedation = m.route === 'Infusion' || m.freq === 'Infusion';
          return (
            <View style={{ gap: 10 }}>
              <View style={{ alignItems: 'center', padding: 12, backgroundColor: t.surface2, borderRadius: 12 }}>
                <Text style={{ fontSize: 20, fontWeight: '600', color: t.ink }}>{m.name}</Text>
                <Text style={{ fontSize: 12, color: t.ink3, marginTop: 4 }}>{m.dose} · {m.route} · {m.freq}</Text>
              </View>
              <View>
                <Field
                  label={tr('martab.timeGiven', 'Time given (HH:MM)')}
                  placeholder={tr('martab.egTime', 'e.g. 14:00')}
                  keyboardType="numbers-and-punctuation"
                  value={adminTime}
                  onChangeText={setAdminTime}
                />
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                  {([['Now', 0], ['−15m', 15], ['−30m', 30], ['−1h', 60]] as Array<[string, number]>).map(([lbl, mins]) => (
                    <Pressable key={lbl} onPress={() => setAdminTime(shiftHHMM(mins))}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: t.ink2 }}>{mins === 0 ? tr('lines.now', 'Now') : lbl}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={{ fontSize: 11, color: t.ink3, marginTop: 6 }}>
                  {tr('martab.lateHint', 'If the drug was already given at the bedside, set the actual time — it will be recorded as a late entry.')}
                </Text>
              </View>
              {sedation ? (
                <>
                  <Text style={{ fontSize: 12, color: t.ink3 }}>
                    {m.name} {tr('martab.continuousHint', 'is a continuous infusion — record the current rate.')}
                  </Text>
                  <Field
                    label={tr('martab.rateReq', 'Rate *')} unit="ml/hr"
                    placeholder={tr('martab.eg8', 'e.g. 8')}
                    keyboardType="decimal-pad"
                    value={adminRate}
                    onChangeText={(txt) => setAdminRate(txt.replace(/[^0-9.]/g, ''))}
                  />
                </>
              ) : (
                <>
                  <Field label={tr('martab.doseGiven', 'Dose given')} value={adminDose} onChangeText={setAdminDose} placeholder={m.dose} />
                  {m.route === 'IV' && (
                    <>
                      <Field
                        label={tr('martab.dilutionVolume', 'Dilution / Volume')} unit="mL"
                        placeholder={tr('martab.egOptional100', 'Optional — e.g. 100')}
                        keyboardType="decimal-pad"
                        value={adminDilution}
                        onChangeText={(txt) => setAdminDilution(txt.replace(/[^0-9.]/g, ''))}
                      />
                      <Text style={{ fontSize: 11, color: t.ink3 }}>
                        {tr('martab.volumeToIO', 'The volume entered is added as an Input on the I/O chart.')}
                      </Text>
                    </>
                  )}
                </>
              )}
            </View>
          );
        })()}
      </Sheet>

      {/* Edit medication sheet — SENIOR only */}
      <Sheet open={!!editingId} onClose={() => !editBusy && setEditingId(null)} title={tr('martab.editTitle', 'Edit medication')}
        footer={<>
          <Button variant="outline" onPress={() => setEditingId(null)} disabled={editBusy}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" icon="check" loading={editBusy} disabled={editBusy} onPress={async () => {
            const m = patient.medications.find(x => x.id === editingId);
            if (!m) { setEditingId(null); return; }
            setEditBusy(true);
            try {
              if (ICU.mode === 'live') {
                await ICU.updateMedLive(patient.id, m.id, {
                  dose: eDose.trim() || undefined,
                  route: eRoute,
                  frequency: eFreq,
                  infusionRate: eRate.trim() || undefined,
                  otherInstructions: eInstructions.trim() || undefined,
                });
              } else {
                m.dose = eDose || m.dose; m.route = eRoute; m.freq = eFreq; m.rate = eRate || m.rate;
                ICU.pushToast({ tone: 'ok', msg: tr('martab.updatedDemo', 'Medication updated (demo)') });
                ICU.bump();
              }
              setEditingId(null);
            } finally {
              setEditBusy(false);
            }
          }}>{tr('btn.save', 'Save')}</Button>
        </>}
      >
        {editingId && (() => {
          const m = patient.medications.find(x => x.id === editingId);
          return (
            <View style={{ gap: 12 }}>
              <View style={{ alignItems: 'center', padding: 12, backgroundColor: t.surface2, borderRadius: 12 }}>
                <Text style={{ fontSize: 18, fontWeight: '600', color: t.ink }}>{m?.name}</Text>
                <Text style={{ fontSize: 11, color: t.ink3, marginTop: 2 }}>{tr('martab.editingOrder', 'Editing order')}</Text>
              </View>
              <Field label={tr('martab.dose', 'Dose')} value={eDose} onChangeText={setEDose} placeholder={tr('martab.eg1g', 'e.g. 1 g')} />
              <View>
                <Text style={pickLabel(t)}>{tr('martab.route', 'Route')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {DRUG_ROUTES.map(r => {
                    const on = eRoute === r;
                    return (
                      <Pressable key={r} onPress={() => setERoute(r)}
                        style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: on ? t.accent : t.line2, backgroundColor: on ? t.accentSoft : t.surface }}>
                        <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: on ? t.accentInk : t.ink2 }}>{r}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View>
                <Text style={pickLabel(t)}>{tr('martab.frequency', 'Frequency')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {DRUG_FREQUENCIES.map(f => {
                    const on = eFreq === f.value;
                    return (
                      <Pressable key={f.value} onPress={() => setEFreq(f.value)}
                        style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: on ? t.accent : t.line2, backgroundColor: on ? t.accentSoft : t.surface }}>
                        <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: on ? t.accentInk : t.ink2 }}>{f.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Field label={tr('martab.infusionRate', 'Infusion rate')} placeholder={tr('martab.eg5mlhr', 'e.g. 5 ml/hr')} value={eRate} onChangeText={setERate} />
              <Field label={tr('martab.instructions', 'Instructions')} placeholder={tr('common.optional', 'Optional')} value={eInstructions} onChangeText={setEInstructions} />
            </View>
          );
        })()}
      </Sheet>

      {/* Add medication sheet — mirrors the web app */}
      <Sheet open={showAdd} onClose={() => !addBusy && setShowAdd(false)} title={tr('martab.addTitle', 'Add medication')}
        footer={<>
          <Button variant="outline" onPress={() => setShowAdd(false)} disabled={addBusy}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" loading={addBusy} disabled={addBusy || (allergyHits.length > 0 && !allergyReviewed)} onPress={async () => {
            if (!aName.trim()) { ICU.pushToast({ tone: 'crit', msg: tr('martab.enterDrug', 'Enter a drug name') }); return; }
            if (!aFluid && !aDose.trim()) { ICU.pushToast({ tone: 'crit', msg: tr('mar.doseRequired') }); return; }
            if (allergyHits.length > 0 && !allergyReviewed) { ICU.pushToast({ tone: 'crit', msg: tr('allergy.mustReview') }); return; }
            // Numbers are checked here, so a slip such as "5..0" is not sent as something else.
            const dilutionText = aDilution.trim();
            const dilution = dilutionText ? Number(dilutionText) : undefined;
            if (dilution !== undefined && (!/^\d+(\.\d*)?$/.test(dilutionText) || dilution < 1 || dilution > 20000)) {
              ICU.pushToast({ tone: 'crit', msg: tr('mar.dilutionInvalid') });
              return;
            }
            const reminderText = aDuration.trim();
            const durationReminder = reminderText ? Number(reminderText) : undefined;
            if (durationReminder !== undefined && (!/^\d+$/.test(reminderText) || durationReminder < 1 || durationReminder > 365)) {
              ICU.pushToast({ tone: 'crit', msg: tr('mar.reminderInvalid') });
              return;
            }
            setAddBusy(true);
            try {
              if (ICU.mode === 'live') {
                const saved = await ICU.prescribeMedLive(patient.id, {
                  allergyReviewed: allergyHits.length > 0,
                  name: aName.trim(),
                  dose: aFluid ? undefined : aDose.trim(),
                  route: aRoute,
                  frequency: aFreq,
                  infusionRate: aRate.trim() || undefined,
                  dilution,
                  durationReminder,
                  otherInstructions: aInstructions.trim() || undefined,
                });
                // Not saved (the reason was shown): keep the sheet so nothing has to be retyped.
                if (!saved) return;
              } else {
                ICU.pushToast({ tone: 'ok', msg: tr('martab.addedDemo', 'Medication added (demo)') });
              }
              setShowAdd(false);
              resetAdd();
            } finally {
              setAddBusy(false);
            }
          }}>{tr('btn.add', 'Add')}</Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <View>
            <Field label={tr('martab.drug', 'Drug')} placeholder={tr('martab.drugPlaceholder', 'Type or pick a drug…')} value={aName} onChangeText={(v) => { setAName(v); setAllergyReviewed(false); }} />
            {aName.trim().length === 0 || !COMMON_ICU_DRUGS.some(d => d.name.toLowerCase() === aName.toLowerCase().trim()) ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {suggestions.map(d => (
                  <Pressable
                    key={d.name}
                    onPress={() => { setAName(d.name); setADose(d.defaultDose); setARoute(d.defaultRoute); setAllergyReviewed(false); }}
                    style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: t.line2, backgroundColor: t.surface2 }}
                  >
                    <Text style={{ fontSize: 12, color: t.ink2 }}>{d.name}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>

          {/* Allergy check against what is recorded for this patient */}
          {allergyHits.length > 0 ? (
            <View style={{ padding: 12, borderRadius: 12, borderWidth: 1, gap: 8,
              borderColor: allergySerious ? t.critLine : t.warnLine, backgroundColor: allergySerious ? t.critBg : t.warnBg }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name="alert" size={16} color={allergySerious ? t.critFg : t.warnFg} />
                <Text style={{ fontSize: 13, fontWeight: '700', color: allergySerious ? t.critFg : t.warnFg }}>{tr('allergy.warningTitle')}</Text>
              </View>
              {allergyHits.map((w, i) => (
                <Text key={i} style={{ fontSize: 12, color: w.level === 'cross' ? t.warnFg : t.critFg }}>• {w.reason}</Text>
              ))}
              <Checkbox checked={allergyReviewed} onChange={setAllergyReviewed}>{tr('allergy.reviewed')}</Checkbox>
            </View>
          ) : (!patient.noKnownAllergies && (patient.allergies || []).length === 0) ? (
            <Text style={{ fontSize: 11, color: t.warnFg }}>{tr('allergy.notRecordedHint')}</Text>
          ) : null}

          {!aFluid ? (
            <View>
              <Field label={tr('martab.doseReq', 'Dose *')} placeholder={tr('martab.egDose', 'e.g. 1 g, 500 mg')} value={aDose} onChangeText={setADose} />
              {perKg ? (
                <Text style={{ fontSize: 11, color: t.ink3, marginTop: 4 }}>= {perKg} ({patient.weightKg} kg)</Text>
              ) : null}
            </View>
          ) : null}
          <Checkbox checked={aFluid} onChange={setAFluid}>{tr('mar.isFluid')}</Checkbox>

          <View>
            <Text style={pickLabel(t)}>{tr('martab.route', 'Route')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {DRUG_ROUTES.map(r => {
                const on = aRoute === r;
                return (
                  <Pressable key={r} onPress={() => setARoute(r)}
                    style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: on ? t.accent : t.line2, backgroundColor: on ? t.accentSoft : t.surface }}>
                    <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: on ? t.accentInk : t.ink2 }}>{r}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text style={pickLabel(t)}>{tr('martab.frequency', 'Frequency')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {DRUG_FREQUENCIES.map(f => {
                const on = aFreq === f.value;
                return (
                  <Pressable key={f.value} onPress={() => setAFreq(f.value)}
                    style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: on ? t.accent : t.line2, backgroundColor: on ? t.accentSoft : t.surface }}>
                    <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: on ? t.accentInk : t.ink2 }}>{f.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label={tr('martab.infusionRate', 'Infusion rate')} placeholder={tr('martab.eg5mlhr', 'e.g. 5 ml/hr')} value={aRate} onChangeText={setARate} /></View>
            <View style={{ flex: 1 }}><Field label={tr('martab.dilution', 'Dilution')} unit="mL" placeholder={tr('martab.eg50', 'e.g. 50')} keyboardType="numeric" value={aDilution} onChangeText={(x) => setADilution(x.replace(/[^0-9.]/g, ''))} /></View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label={tr('martab.reminderDays', 'Reminder (days)')} placeholder={tr('martab.eg5', 'e.g. 5')} keyboardType="numeric" value={aDuration} onChangeText={(x) => setADuration(x.replace(/[^0-9]/g, ''))} /></View>
            <View style={{ flex: 1 }}><Field label={tr('martab.instructions', 'Instructions')} placeholder={tr('common.optional', 'Optional')} value={aInstructions} onChangeText={setAInstructions} /></View>
          </View>
        </View>
      </Sheet>
    </View>
  );
}

// ── 7-day MAR report — mirrors the web app's MARPrintView (A4 landscape) ──
function buildMARReportHtml(patient: Patient, medications: Medication[], nurse: string): string {
  const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
  const today = new Date();
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (6 - i));
    return d;
  });
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const initials = (name: string) => name ? name.trim().split(/\s+/).map(n => n[0]).join('').toUpperCase() : 'RN';
  const hm = (d: Date) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dOnly = (d: Date) => d.toLocaleDateString();

  const headCols = dates.map(d => `
    <th>
      <div class="dow">${d.toLocaleDateString([], { weekday: 'short' })}</div>
      <div class="dm">${d.toLocaleDateString([], { month: 'numeric', day: 'numeric' })}</div>
    </th>`).join('');

  const rows = medications.map((m, i) => {
    const cells = dates.map(date => {
      const admins = (m.history || []).filter(h => sameDay(new Date(h.t), date));
      const chips = admins.map(a => `
        <div class="chip">
          <div class="chip-t">${esc(hm(a.t))}</div>
          <div class="chip-u">${esc(initials(a.by))}</div>
        </div>`).join('');
      return `<td class="day">${chips}</td>`;
    }).join('');
    return `
      <tr class="${i % 2 === 0 ? 'even' : 'odd'}">
        <td class="med">
          <div class="mname">${esc(m.name)}</div>
          <div class="mdose"><span class="mono">${esc(m.dose)}</span> • ${esc(m.route)}</div>
          <div class="mfreq">${esc(m.freq)}${m.rate && m.rate !== '—' ? ` • ${esc(m.rate)}` : ''}</div>
        </td>
        ${cells}
      </tr>`;
  }).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>MAR — ${esc(patient.name)}</title>
<style>
  @page { size: A4 landscape; margin: 1cm; }
  body { font-family: -apple-system, system-ui, sans-serif; color: #0f172a; margin: 0; padding: 16px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 20px; }
  .title { font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 2px; color: #1e293b; margin: 0; }
  .week { font-size: 12px; font-weight: 600; color: #475569; margin-top: 4px; }
  .pt { text-align: right; }
  .pt h2 { font-size: 20px; font-weight: 800; margin: 0; }
  .pt p { margin: 2px 0; font-size: 12px; color: #334155; }
  .pt .nurse { font-size: 11px; font-weight: 700; color: #0f172a; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
  th, td { border: 1px solid #cbd5e1; padding: 6px; vertical-align: top; }
  thead tr { background: #f1f5f9; border-top: 2px solid #1e293b; border-bottom: 2px solid #1e293b; }
  th { text-align: center; width: 11%; }
  th:first-child { width: 20%; text-align: left; }
  .dow { font-weight: 700; }
  .dm { font-size: 10px; color: #64748b; }
  tr.odd td { background: #f8fafc; }
  .med .mname { font-weight: 700; font-size: 13px; }
  .med .mdose { margin-top: 4px; }
  .mono { font-family: ui-monospace, monospace; background: #e2e8f0; padding: 0 4px; border-radius: 3px; }
  .med .mfreq { font-size: 10px; color: #64748b; font-style: italic; margin-top: 4px; }
  td.day { height: 84px; }
  .chip { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; padding: 3px; margin-bottom: 4px; font-size: 9px; }
  .chip-t { font-weight: 700; text-align: center; }
  .chip-u { text-align: center; color: #475569; }
  .foot { font-size: 10px; color: #94a3b8; margin-top: 40px; text-align: center; }
</style></head>
<body>
  <div class="head">
    <div>
      <h1 class="title">Medication Administration Record (7-Day)</h1>
      <div class="week">Week of: ${esc(dOnly(dates[0]))} – ${esc(dOnly(dates[6]))}</div>
    </div>
    <div class="pt">
      <h2>${esc(patient.name)}</h2>
      <p>MRN: ${esc(patient.mrn)} | Age: ${esc(patient.age)} | ${esc(patient.gender)}</p>
      ${patient.bed ? `<p>Bed: ${esc(patient.bed)}</p>` : ''}
      ${nurse ? `<div class="nurse">Nurse: ${esc(nurse)}</div>` : ''}
    </div>
  </div>
  <table>
    <thead><tr><th>Medication / Dose / Route</th>${headCols}</tr></thead>
    <tbody>${rows || `<tr><td colspan="8" style="padding:32px;text-align:center;color:#94a3b8;font-style:italic">No active medications</td></tr>`}</tbody>
  </table>
  <div class="foot">Printed via ICU Manager • Confidential Clinical Document • Page 1 of 1</div>
  <script>setTimeout(function(){ try { window.print(); } catch(e) {} }, 600);</script>
</body></html>`;
}

const pickLabel = (t: any) => ({
  fontSize: 11 as const, fontWeight: '700' as const, color: t.ink3,
  textTransform: 'uppercase' as const, letterSpacing: 0.6, marginBottom: 6,
});

const styles = StyleSheet.create({
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
});
