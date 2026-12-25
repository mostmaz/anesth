import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, Linking, ScrollView } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtTime, fmtDate, Patient } from '../../data/mockICU';
import { Card, CardHead } from '../../components/Card';
import { VitalTile } from '../../components/VitalTile';
import { LineChart } from '../../components/LineChart';
import { Sheet } from '../../components/Sheet';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { PrintIntervalPicker, filterByInterval, intervalLabel, PrintInterval } from '../../components/PrintIntervalPicker';
import * as api from '../../api/endpoints';
import { getFileUrl } from '../../api/config';
import { Checkbox } from '../../components/Checkbox';
import { Chips, GroupLabel } from '../../components/Chips';
import { useT } from '../../i18n';
import { GCS_EYE, GCS_MOTOR, GCS_VERBAL, RASS_LEVELS, gcsLabel, gcsTotal, rassLabel } from '../../shared/scores';
import { PAIN_SCALES, vitalsProblems } from '../../shared/ranges';
import { infusedSinceLastRate } from '../../shared/dosing';

const PAIN_SCALE_KEYS = ['NRS', 'CPOT', 'BPS'] as const;
type PainScale = typeof PAIN_SCALE_KEYS[number];
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

const EMPTY_READING = { hr: 0, sys: 0, dia: 0, spo: 0, temp: 0, rr: 0, rbs: 0, t: new Date() };

export function VitalsTab({ patient }: { patient: Patient }) {
  const t = useTokens();
  // Always have a safe default — liveReadings may not be populated yet on first open
  const r = useICU(s => s.liveReadings[patient.id]) || EMPTY_READING;
  const ICU = useICU();
  const [printBusy, setPrintBusy] = useState(false);
  const [printInterval, setPrintInterval] = useState<PrintInterval>(12);
  const [customHours, setCustomHours] = useState('');

  // ── Print vitals report → host HTML on server → open http URL in browser ──
  // Opening an http(s) page (not a data: URI) lets Chrome reliably Print / Save-as-PDF.
  const handlePrint = async () => {
    setPrintBusy(true);
    try {
      const windowed = filterByInterval(patient.vitals, printInterval);
      // Cap to keep the report reasonable if a huge window is chosen
      const rows = windowed.slice(-500);
      const label = intervalLabel(printInterval);
      const html = buildVitalsReportHtml(patient, rows, label);
      const hosted = await api.hostReport(html, `vitals-${patient.mrn || patient.id}`);
      const url = getFileUrl(hosted.url);
      await Linking.openURL(url);
      setShowPrint(false);
      ICU.pushToast({ tone: 'info', msg: tr('vitaltab.openedReport', 'Opened report — tap ⋮ → Print → Save as PDF') });
    } catch (e: any) {
      ICU.pushToast({ tone: 'crit', msg: e?.message || tr('vitaltab.printFailed', 'Print failed') });
    } finally {
      setPrintBusy(false);
    }
  };
  const [chart, setChart] = useState<'hr' | 'spo' | 'bp' | 'temp' | 'rr'>('hr');
  const [showEntry, setShowEntry] = useState(false);
  const [showPrint, setShowPrint] = useState(false);
  const [entry, setEntry] = useState<Record<string, string>>({});
  const [drugRates, setDrugRates] = useState<Record<string, string>>({});
  const { t: tr, ago } = useT();
  // GCS / RASS descriptors are shown translated; the numbers are what gets saved.
  const rassKey = (v: number) => `vitaltab.rass${v < 0 ? 'M' + -v : v}`;
  const rassText = (v?: number | null) => {
    const level = RASS_LEVELS.find(l => l.value === v);
    return level ? `${level.value > 0 ? '+' : ''}${level.value} ${tr(rassKey(level.value), level.label)}` : rassLabel(v);
  };
  const [saving, setSaving] = useState(false);
  // Neurological, sedation and pain scores charted with the observation (all optional).
  const [gcsE, setGcsE] = useState<number | null>(null);
  const [gcsV, setGcsV] = useState<number | null>(null);
  const [gcsM, setGcsM] = useState<number | null>(null);
  const [intubated, setIntubated] = useState(false);
  const [rass, setRass] = useState<number | null>(null);
  const [painScale, setPainScale] = useState<PainScale>('NRS');
  const [pain, setPain] = useState<number | null>(null);
  const resetEntry = () => {
    setEntry({}); setDrugRates({});
    setGcsE(null); setGcsV(null); setGcsM(null); setIntubated(false);
    setRass(null); setPainScale('NRS'); setPain(null);
  };
  const gcsPreview = gcsLabel({ eye: gcsE, verbal: gcsV, motor: gcsM, intubated });

  // The newest charted score of each kind, for the summary card.
  const latestWith = (has: (v: typeof patient.vitals[number]) => boolean) => {
    for (let i = patient.vitals.length - 1; i >= 0; i--) if (has(patient.vitals[i])) return patient.vitals[i];
    return undefined;
  };
  const lastGcs = latestWith(v => gcsTotal({ eye: v.gcsEye, verbal: v.gcsVerbal, motor: v.gcsMotor, intubated: v.gcsIntubated }) != null);
  const lastRass = latestWith(v => v.rass != null);
  const lastPain = latestWith(v => v.painScore != null);
  const printCount = filterByInterval(patient.vitals, printInterval).length;

  // Charted alongside vitals: every active drug whose MAR route of administration
  // is "Infusion". Their ml/hr rate is recorded, and feeds the I/O intake.
  const infusionMeds = patient.medications.filter(m => m.active && (m.route === 'Infusion' || m.freq === 'Infusion'));

  // Chronological ml/hr rates charted per infusion drug, drawn from its MAR history.
  const infusionRateHistory = infusionMeds.map(m => ({
    m,
    points: (m.history || [])
      .map(h => ({ t: new Date(h.t).getTime(), rate: parseFloat((h.dose || '').match(/[\d.]+/)?.[0] || '') }))
      .filter(p => Number.isFinite(p.rate) && Number.isFinite(p.t))
      .sort((a, b) => a.t - b.t),
  }));

  // Rate charted nearest a given vital's time (within 30 min), else '—'.
  const rateAt = (points: { t: number; rate: number }[], time: number) => {
    let best: { t: number; rate: number } | null = null;
    for (const p of points) {
      if (best === null || Math.abs(p.t - time) < Math.abs(best.t - time)) best = p;
    }
    if (!best) return '—';
    return Math.abs(best.t - time) <= 30 * 60_000 ? String(best.rate) : '—';
  };

  // Ensure meds are loaded so support infusions appear even if Vitals is opened first.
  useEffect(() => {
    if (ICU.mode === 'live' && patient.medications.length === 0) {
      ICU.loadMar(patient.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id]);

  const last24 = patient.vitals.slice(-24);
  const ranges: Record<string, { values: number[]; color: string; label: string; ref: [number, number] }> = {
    hr: { values: last24.map(v => v.hr), color: t.sigHr, label: `${tr('scores.c.heartRate', 'Heart rate')} · bpm`, ref: [60, 100] },
    spo: { values: last24.map(v => v.spo), color: t.sigSpo, label: 'SpO₂ · %', ref: [94, 100] },
    bp: { values: last24.map(v => v.sys), color: t.sigBp, label: `${tr('vitaltab.systolicBp', 'Systolic BP')} · mmHg`, ref: [100, 140] },
    temp: { values: last24.map(v => v.temp), color: t.sigTemp, label: `${tr('scores.c.temperature', 'Temperature')} · °C`, ref: [36.5, 37.5] },
    rr: { values: last24.map(v => v.rr), color: t.sigRr, label: tr('scores.c.respiratoryRate', 'Respiratory rate'), ref: [12, 20] },
  };
  const cur = ranges[chart];

  return (
    <View style={{ gap: 14 }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{tr('vitaltab.title', 'Vital Signs')}</Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('vitaltab.realtime', 'Real-time monitoring')} · {tr('vitaltab.last', 'last')} {patient.vitals.length} {tr('vitaltab.readings', 'readings')}</Text>
        </View>
        <Button size="icon-sm" variant="outline" icon="printer" onPress={() => setShowPrint(true)} />
        <Button size="sm" variant="primary" icon="plus" onPress={() => setShowEntry(true)}>{tr('btn.add', 'Add')}</Button>
      </View>

      {/* Big live tiles */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><VitalTile label={tr('scores.c.heartRate', 'Heart rate')} value={r.hr} unit="bpm" icon="heart" signal="sigHr" big blip /></View>
        <View style={{ flex: 1 }}><VitalTile label="SpO₂" value={r.spo} unit="%" icon="droplet" signal="sigSpo" big blip /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><VitalTile label={tr('vitaltab.bloodPressure', 'Blood pressure')} value={`${r.sys}/${r.dia}`} unit="mmHg" icon="activity" signal="sigBp" big /></View>
        <View style={{ flex: 1 }}><VitalTile label={tr('scores.c.temperature', 'Temperature')} value={String(r.temp)} unit="°C" icon="thermo" signal="sigTemp" big /></View>
      </View>

      {/* Latest neuro / sedation / pain scores */}
      {(lastGcs || lastRass || lastPain) && (
        <Card tight>
          <CardHead title={tr('vitals.scoresTitle')} icon="activity" iconTone="info" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1.4 }}>
              <Text style={{ fontSize: 9, fontWeight: '700', color: t.ink3, letterSpacing: 1 }}>GCS</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>
                {lastGcs ? gcsLabel({ eye: lastGcs.gcsEye, verbal: lastGcs.gcsVerbal, motor: lastGcs.gcsMotor, intubated: lastGcs.gcsIntubated }) : '—'}
              </Text>
              {lastGcs ? <Text style={{ fontSize: 10, color: t.ink3 }}>{ago(lastGcs.t)}</Text> : null}
            </View>
            <View style={{ flex: 1.2 }}>
              <Text style={{ fontSize: 9, fontWeight: '700', color: t.ink3, letterSpacing: 1 }}>RASS</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{lastRass ? rassText(lastRass.rass) : '—'}</Text>
              {lastRass ? <Text style={{ fontSize: 10, color: t.ink3 }}>{ago(lastRass.t)}</Text> : null}
            </View>
            <View style={{ flex: 0.9 }}>
              <Text style={{ fontSize: 9, fontWeight: '700', color: t.ink3, letterSpacing: 1 }}>{tr('vitals.pain').toUpperCase()}</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>
                {lastPain ? `${lastPain.painScore} ${lastPain.painScale || 'NRS'}` : '—'}
              </Text>
              {lastPain ? <Text style={{ fontSize: 10, color: t.ink3 }}>{ago(lastPain.t)}</Text> : null}
            </View>
          </View>
        </Card>
      )}

      {/* Trend chart */}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: t.ink }}>{cur.label}</Text>
            <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('vitaltab.ref', 'Ref')} {cur.ref[0]}–{cur.ref[1]}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {(['hr', 'spo', 'bp', 'temp', 'rr'] as const).map(k => (
              <Pressable key={k} onPress={() => setChart(k)}
                style={{
                  paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8,
                  backgroundColor: chart === k ? t.accentSoft : 'transparent',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '600', color: chart === k ? t.accentInk : t.ink3 }}>
                  {k === 'spo' ? 'SpO₂' : k === 'temp' ? 'T' : k.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
        <LineChart series={[{ values: cur.values, color: cur.color }]} refRange={cur.ref} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ fontSize: 10, color: t.ink3 }}>{ago(last24[0]?.t || new Date())}</Text>
          <Text style={{ fontSize: 10, color: t.ink3 }}>{tr('vitaltab.now', 'now')}</Text>
        </View>
      </Card>

      {/* History table — horizontally scrollable so infusion-rate columns fit on narrow screens */}
      <Card tight>
        <CardHead title={tr('vitaltab.history', 'History')} subtitle={`${patient.vitals.length} ${tr('signoff.entries', 'entries')}`} icon="clipboard" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View>
            <View style={[styles.headRow, { borderBottomColor: t.line }]}>
              <Text style={[styles.th, { color: t.ink3, width: 104 }]}>{tr('lines.insertedTime', 'Time')}</Text>
              <Text style={[styles.th, { color: t.ink3, width: 36 }]}>HR</Text>
              <Text style={[styles.th, { color: t.ink3, width: 60 }]}>BP</Text>
              <Text style={[styles.th, { color: t.ink3, width: 40 }]}>SpO₂</Text>
              <Text style={[styles.th, { color: t.ink3, width: 36 }]}>T</Text>
              <Text style={[styles.th, { color: t.ink3, width: 28 }]}>RR</Text>
              <Text style={[styles.th, { color: t.ink3, width: 44 }]}>GCS</Text>
              <Text style={[styles.th, { color: t.ink3, width: 40 }]}>RASS</Text>
              <Text style={[styles.th, { color: t.ink3, width: 58 }]}>{tr('vitals.pain')}</Text>
              {infusionRateHistory.map(({ m }) => (
                <Text key={m.id} numberOfLines={1} style={[styles.th, { color: t.accentInk, width: 64 }]}>{m.name}</Text>
              ))}
            </View>
            {[...patient.vitals].reverse().slice(0, 30).map(v => {
              const vt = new Date(v.t).getTime();
              return (
                <View key={v.id} style={[styles.row, { borderTopColor: t.line }]}>
                  <Text style={[styles.td, { color: t.ink2, width: 104 }]}>{fmtDate(v.t)} · {fmtTime(v.t)}</Text>
                  <Text style={[styles.td, { color: t.sigHr, width: 36 }]}>{v.hr || '—'}</Text>
                  <Text style={[styles.td, { color: t.sigBp, width: 60 }]}>{v.sys || v.dia ? `${v.sys || '—'}/${v.dia || '—'}` : '—'}</Text>
                  <Text style={[styles.td, { color: t.sigSpo, width: 40 }]}>{v.spo || '—'}</Text>
                  <Text style={[styles.td, { color: t.sigTemp, width: 36 }]}>{v.temp || '—'}</Text>
                  <Text style={[styles.td, { color: t.sigRr, width: 28 }]}>{v.rr || '—'}</Text>
                  <Text style={[styles.td, { color: t.ink2, width: 44 }]}>
                    {(() => { const g = gcsTotal({ eye: v.gcsEye, verbal: v.gcsVerbal, motor: v.gcsMotor, intubated: v.gcsIntubated }); return g == null ? '—' : `${g}${v.gcsIntubated ? 'T' : ''}`; })()}
                  </Text>
                  <Text style={[styles.td, { color: t.ink2, width: 40 }]}>{v.rass == null ? '—' : `${v.rass > 0 ? '+' : ''}${v.rass}`}</Text>
                  <Text style={[styles.td, { color: t.ink2, width: 58 }]}>{v.painScore == null ? '—' : `${v.painScore} ${v.painScale || 'NRS'}`}</Text>
                  {infusionRateHistory.map(({ m, points }) => (
                    <Text key={m.id} style={[styles.td, { color: t.accentInk, width: 64 }]}>{rateAt(points, vt)}</Text>
                  ))}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </Card>

      {/* Add vitals sheet */}
      <Sheet open={showEntry} onClose={() => !saving && setShowEntry(false)} title={tr('vitaltab.addTitle', 'Add vitals')}
        footer={<>
          <Button variant="outline" onPress={() => setShowEntry(false)} disabled={saving}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" loading={saving} disabled={saving} onPress={async () => {
            // Defensive parser: reject any non-finite input (letters, NaN, "N", "--")
            // instead of letting it reach the backend.
            const parseNum = (raw: any): number | undefined => {
              if (raw == null) return undefined;
              const str = String(raw).trim();
              if (str === '' || str === 'NaN' || str === '--') return undefined;
              const n = Number(str);
              return Number.isFinite(n) ? n : undefined;
            };

            // Collect any field with a typed value that didn't parse — show error.
            const bad: string[] = [];
            const validated: Record<string, number | undefined> = {};
            (['hr','sys','dia','spo','temp','rbs','rr'] as const).forEach(k => {
              const raw = entry[k];
              if (raw == null || String(raw).trim() === '') {
                validated[k] = undefined;
                return;
              }
              const n = parseNum(raw);
              if (n === undefined) bad.push(k.toUpperCase());
              else validated[k] = n;
            });
            if (bad.length > 0) {
              ICU.pushToast({ tone: 'crit', msg: `${tr('vitaltab.invalidNumber', 'Invalid number for')} ${bad.join(', ')}` });
              return;
            }
            // Infusion rates (ml/hr) charted per infusion drug → recorded as an
            // administration; the volume since the last charted rate feeds the I/O intake.
            const rateEntries = infusionMeds
              .map(m => ({ m, rate: (drugRates[m.id] || '').trim() }))
              .filter(x => x.rate !== '' && Number.isFinite(Number(x.rate)) && Number(x.rate) > 0);

            // Did the user actually type any vital sign (vs. only an infusion rate or a score)?
            const anyVitalTyped = (['hr', 'sys', 'dia', 'spo', 'temp', 'rbs', 'rr'] as const)
              .some(k => entry[k] != null && String(entry[k]).trim() !== '');

            // GCS is charted as a whole: eye and motor always, verbal unless intubated.
            const gcsStarted = gcsE != null || gcsV != null || gcsM != null || intubated;
            if (gcsStarted && gcsTotal({ eye: gcsE, verbal: gcsV, motor: gcsM, intubated }) == null) {
              ICU.pushToast({ tone: 'crit', msg: tr('vitals.gcsIncomplete') });
              return;
            }
            const anyScore = gcsStarted || rass != null || pain != null;

            if (!anyVitalTyped && !anyScore && rateEntries.length === 0) {
              ICU.pushToast({ tone: 'crit', msg: tr('vitals.enterSomething') });
              return;
            }

            // Core vitals are required only when recording a vitals row. A rate-only or
            // score-only entry skips this so it can be logged on its own.
            if (anyVitalTyped) {
              const required: Array<[keyof typeof validated, string]> = [
                ['hr', tr('vitaltab.pulse', 'Pulse')], ['spo', 'SpO₂'], ['sys', tr('vitaltab.bpSys', 'BP Sys')], ['dia', tr('vitaltab.bpDia', 'BP Dia')], ['temp', tr('vitaltab.temp', 'Temp')],
              ];
              const missing = required.filter(([k]) => validated[k] === undefined).map(([, l]) => l);
              if (missing.length > 0) {
                ICU.pushToast({ tone: 'crit', msg: `${tr('vitaltab.required', 'Required:')} ${missing.join(', ')}` });
                return;
              }
            }

            const payload = {
              hr: validated.hr,
              sys: validated.sys,
              dia: validated.dia,
              spo: validated.spo,
              temp: validated.temp,
              rbs: validated.rbs,
              rr: validated.rr,
              gcsEye: gcsE ?? undefined,
              gcsVerbal: intubated ? undefined : (gcsV ?? undefined),
              gcsMotor: gcsM ?? undefined,
              gcsIntubated: gcsStarted ? intubated : undefined,
              rass: rass ?? undefined,
              painScore: pain ?? undefined,
              painScale: pain != null ? painScale : undefined,
            };

            // Same limits the server applies — a slip such as HR 800 is caught here.
            const problems = vitalsProblems({
              heartRate: payload.hr, bpSys: payload.sys, bpDia: payload.dia, spo2: payload.spo, temp: payload.temp,
              rr: payload.rr, rbs: payload.rbs, gcsEye: payload.gcsEye, gcsVerbal: payload.gcsVerbal, gcsMotor: payload.gcsMotor,
              rass: payload.rass, painScore: payload.painScore, painScale: payload.painScale,
            });
            if (problems.length > 0) {
              ICU.pushToast({ tone: 'crit', msg: problems.join('. ') });
              return;
            }

            setSaving(true);
            try {
              if (ICU.mode === 'live') {
                if (anyVitalTyped || anyScore) {
                  const outcome = await ICU.addVitalLive(patient.id, payload);
                  // Not saved (the reason was shown): keep the sheet so nothing has to be retyped.
                  if (outcome === 'failed') return;
                }
                let charted = 0;
                let queued = 0;
                for (const { m, rate } of rateEntries) {
                  // Volume infused since the last charted rate (paused time left out).
                  const infused = infusedSinceLastRate((m.history || []).map(h => ({ status: h.status, timestamp: h.t, dose: h.dose })));
                  const outcome = await ICU.administerMedLive(patient.id, m.id, `${rate} ml/hr`, undefined, undefined, 'Given', true);
                  if (outcome === 'failed') continue;
                  if (outcome === 'queued') queued++; else charted++;
                  if (infused) {
                    await ICU.addIOLive(patient.id, { type: 'IN', category: `Infusion · ${m.name}`, amount: infused.volume, notes: `${infused.rate} ml/hr × ${infused.hours}h` }, true);
                  }
                }
                if (charted > 0) ICU.pushToast({ tone: 'ok', msg: `${tr('vitaltab.charted', 'Charted')} ${charted} ${charted === 1 ? tr('vitaltab.infusionRate', 'infusion rate') : tr('vitaltab.infusionRates', 'infusion rates')}` });
                if (rateEntries.length > 0 && charted + queued < rateEntries.length) return; // something failed: keep the sheet
              } else {
                ICU.pushToast({ tone: 'ok', msg: tr('vitaltab.recordedDemo', 'Vitals recorded (demo)') });
              }
              setShowEntry(false);
              resetEntry();
            } finally {
              setSaving(false);
            }
          }}>{tr('btn.add', 'Add')}</Button>
        </>}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {([
            // Don't pre-fill with current ticker readings — that triggers React Native
            // to stringify NaN/undefined values like "NaN" into the TextInput, which
            // then round-trips back as the literal string "NaN" if user doesn't edit.
            ['hr', tr('vitaltab.pulseReq', 'Pulse *'), 'bpm'],
            ['spo', 'SpO₂ *', '%'],
            ['sys', tr('vitaltab.bpSysReq', 'BP Sys *'), 'mmHg'],
            ['dia', tr('vitaltab.bpDiaReq', 'BP Dia *'), 'mmHg'],
            ['temp', tr('vitaltab.tempReq', 'Temp *'), '°C'],
            ['rr', 'RR', '/min'],
            ['rbs', 'RBS', 'mg/dL'],
          ] as const).map(([key, l]) => (
            <View key={key} style={{ width: '47%' }}>
              <Field
                label={l}
                value={entry[key] ?? ''}
                placeholder=""
                keyboardType="decimal-pad"
                onChangeText={(text) => {
                  // Strip anything that isn't a digit, period, or leading minus.
                  const cleaned = text.replace(/[^0-9.\-]/g, '');
                  setEntry(prev => ({ ...prev, [key]: cleaned }));
                }}
              />
            </View>
          ))}
        </View>

        {/* Infusion drug rates — recorded as administrations + I/O; not in the printable chart */}
        {infusionMeds.length > 0 && (
          <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 12 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink3, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 }}>
              {tr('vitaltab.infusions', 'Infusions')} · ml/hr
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {infusionMeds.map(m => (
                <View key={m.id} style={{ width: '47%' }}>
                  <Field
                    label={m.name}
                    value={drugRates[m.id] ?? ''}
                    placeholder="ml/hr"
                    keyboardType="decimal-pad"
                    onChangeText={(text) => {
                      const cleaned = text.replace(/[^0-9.]/g, '');
                      setDrugRates(prev => ({ ...prev, [m.id]: cleaned }));
                    }}
                  />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Neurological, sedation and pain scores — all optional */}
        <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 12, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink3, textTransform: 'uppercase', letterSpacing: 0.6 }}>GCS</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: gcsPreview ? t.accentInk : t.ink4 }}>{gcsPreview || '—'}</Text>
          </View>
          <View>
            <GroupLabel>{tr('vitals.gcsEye')}</GroupLabel>
            <Chips value={gcsE} onChange={setGcsE} options={GCS_EYE.map(o => ({ value: o.value, label: `${o.value} · ${tr(`vitaltab.gcsE${o.value}`, o.label)}` }))} />
          </View>
          <View>
            <GroupLabel>{tr('vitals.gcsVerbal')}</GroupLabel>
            <Chips value={intubated ? null : gcsV} onChange={setGcsV} disabled={intubated}
              options={GCS_VERBAL.map(o => ({ value: o.value, label: `${o.value} · ${tr(`vitaltab.gcsV${o.value}`, o.label)}` }))} />
            <View style={{ marginTop: 8 }}>
              <Checkbox checked={intubated} onChange={(v) => { setIntubated(v); if (v) setGcsV(null); }}>{tr('vitals.intubated')}</Checkbox>
            </View>
          </View>
          <View>
            <GroupLabel>{tr('vitals.gcsMotor')}</GroupLabel>
            <Chips value={gcsM} onChange={setGcsM} options={GCS_MOTOR.map(o => ({ value: o.value, label: `${o.value} · ${tr(`vitaltab.gcsM${o.value}`, o.label)}` }))} />
          </View>
        </View>

        <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 12 }}>
          <GroupLabel>{tr('vitals.rass')}</GroupLabel>
          <Chips value={rass} onChange={setRass}
            options={RASS_LEVELS.map(o => ({ value: o.value, label: `${o.value > 0 ? '+' : ''}${o.value} ${tr(rassKey(o.value), o.label)}` }))} />
        </View>

        <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 12, gap: 8 }}>
          <GroupLabel>{tr('vitals.pain')}</GroupLabel>
          <Chips allowClear={false} value={painScale}
            onChange={(v) => { if (v) { setPainScale(v as PainScale); setPain(null); } }}
            options={PAIN_SCALE_KEYS.map(k => ({ value: k as string, label: k === 'NRS' ? 'NRS 0–10' : k === 'CPOT' ? 'CPOT 0–8' : 'BPS 3–12' }))} />
          <Chips value={pain} onChange={setPain}
            options={range(PAIN_SCALES[painScale].min, PAIN_SCALES[painScale].max).map(n => ({ value: n, label: String(n) }))} />
        </View>
      </Sheet>

      {/* Print sheet → opens hosted HTML report in device browser → Print or Save-as-PDF */}
      <Sheet open={showPrint} onClose={() => !printBusy && setShowPrint(false)} title={tr('vitaltab.printTitle', 'Print vitals report')}
        footer={<>
          <Button variant="outline" onPress={() => setShowPrint(false)} disabled={printBusy}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" icon="printer" onPress={handlePrint} loading={printBusy} disabled={printBusy}>
            {printBusy ? tr('vitaltab.preparing', 'Preparing…') : tr('vitaltab.openReport', 'Open report')}
          </Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <PrintIntervalPicker value={printInterval} onChange={setPrintInterval} customHours={customHours} onCustomChange={setCustomHours} />
          <Text style={{ fontSize: 12, color: t.ink3 }}>
            <Text style={{ fontWeight: '700' }}>{printCount}</Text> {printCount === 1 ? tr('vitaltab.reading', 'reading') : tr('vitaltab.readings', 'readings')} {tr('vitaltab.inRangeOpens', 'in range · opens as an A4 report in your browser.')}
          </Text>
          <Text style={{ fontSize: 12, color: t.ink3 }}>
            {tr('vitaltab.onceOpens', 'Once it opens, tap the menu (⋮)')} {tr('vitaltab.arrow', '→')} <Text style={{ fontWeight: '700' }}>{tr('vitaltab.print', 'Print')}</Text> {tr('vitaltab.arrow', '→')} <Text style={{ fontWeight: '700' }}>{tr('vitaltab.savePdf', 'Save as PDF')}</Text> {tr('vitaltab.orPrinter', 'or your printer.')}
          </Text>
        </View>
      </Sheet>
    </View>
  );
}

// ── Helpers ─────────────────────────────────────────────────

// Build a self-contained A4-styled HTML vitals report (no external resources needed).
function buildVitalsReportHtml(patient: Patient, vitals: Array<{ id: string; t: any; hr: number; sys: number; dia: number; spo: number; temp: number; rr: number; rbs: number }>, rangeLabel = 'All records'): string {
  const sorted = [...vitals].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());
  const fmtDT = (d: any) => {
    const date = new Date(d);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'} as any)[c]);
  const rows = sorted.map(v => `
    <tr>
      <td>${fmtDT(v.t)}</td>
      <td>${v.hr || '—'}</td>
      <td>${v.sys || '—'}/${v.dia || '—'}</td>
      <td>${v.spo || '—'}</td>
      <td>${v.temp || '—'}</td>
      <td>${v.rr || '—'}</td>
      <td>${v.rbs || '—'}</td>
    </tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Vitals — ${esc(patient.name)}</title>
<style>
  @page { size: A4; margin: 18mm 14mm; }
  body { font-family: -apple-system, system-ui, sans-serif; color: #0f172a; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .sub { font-size: 12px; color: #64748b; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid #e2e8f0; }
  th { background: #f1f5f9; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: .04em; color: #334155; }
  tr:nth-child(even) td { background: #f8fafc; }
  .footer { margin-top: 18px; font-size: 10px; color: #94a3b8; }
  .meta { display: flex; gap: 24px; font-size: 11px; color: #475569; margin-bottom: 12px; }
  .meta b { color: #0f172a; }
</style></head>
<body>
  <h1>Vital Signs Report</h1>
  <div class="sub">${esc(patient.name)} · MRN ${esc(patient.mrn)} · Generated ${fmtDT(new Date())}</div>
  <div class="meta">
    <span><b>Age:</b> ${esc(patient.age)}</span>
    <span><b>Sex:</b> ${esc(patient.gender)}</span>
    ${patient.bed ? `<span><b>Bed:</b> ${esc(patient.bed)}</span>` : ''}
    <span><b>Range:</b> ${esc(rangeLabel)}</span>
    <span><b>Readings:</b> ${sorted.length}</span>
  </div>
  <table>
    <thead><tr><th>Time</th><th>HR</th><th>BP</th><th>SpO₂</th><th>Temp °C</th><th>RR</th><th>RBS</th></tr></thead>
    <tbody>${rows || '<tr><td colspan=\"7\" style=\"text-align:center;color:#94a3b8;padding:20px\">No vitals recorded</td></tr>'}</tbody>
  </table>
  <div class="footer">ICU Manager — printed from mobile app. Use the browser menu to print or save as PDF.</div>
  <script>setTimeout(function(){ try { window.print(); } catch(e) {} }, 600);</script>
</body></html>`;
}

const styles = StyleSheet.create({
  headRow: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1 },
  row: { flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1 },
  th: { fontSize: 11, fontWeight: '600' },
  td: { fontSize: 12 },
  optRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: 12, borderRadius: 12, borderWidth: 1,
  },
  radio: {
    width: 18, height: 18, borderRadius: 9, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
});
