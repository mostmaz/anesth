import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtDate, fmtTime, Patient } from '../../data/mockICU';
import { Card, CardHead } from '../../components/Card';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import { Pill } from '../../components/Pill';
import { useT } from '../../i18n';
import { limitProblem, VENT_LIMITS } from '../../shared/ranges';
import {
  DRIVING_PRESSURE_LIMIT, PLATEAU_PRESSURE_LIMIT, VT_PER_KG_UPPER,
  drivingPressure, oxygenationBand, pfRatio, predictedBodyWeight, staticCompliance, vtPerKgPbw, vtTargetRange,
} from '../../shared/vent';

const VENT_MODES = ['SIMV-PC', 'SIMV-VC', 'AC-VC', 'AC-PC', 'PSV', 'CPAP', 'BiPAP'];

const EMPTY = { mode: '', rate: '', fio2: '', peep: '', vt: '', ps: '', ie: '', plateau: '', pao2: '' };

export function VentilatorTab({ patient }: { patient: Patient }) {
  const t = useTokens();
  const ICU = useICU();
  const { t: tr } = useT();
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(EMPTY);

  const settings = [...patient.ventilator].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());
  const latest = settings[0];

  const save = async () => {
    if (!f.mode.trim()) { ICU.pushToast({ tone: 'crit', msg: tr('vent.enterMode') }); return; }
    // FiO2 is needed for every calculation below, so it cannot be left empty.
    if (f.fio2.trim() === '') { ICU.pushToast({ tone: 'crit', msg: tr('vent.fio2Required') }); return; }
    const problem = limitProblem(f.rate, VENT_LIMITS.rate) || limitProblem(f.fio2, VENT_LIMITS.fio2)
      || limitProblem(f.ps, VENT_LIMITS.ps) || limitProblem(f.vt, VENT_LIMITS.vt)
      || limitProblem(f.peep, VENT_LIMITS.peep) || limitProblem(f.plateau, VENT_LIMITS.plateau)
      || limitProblem(f.pao2, VENT_LIMITS.pao2);
    if (problem) { ICU.pushToast({ tone: 'crit', msg: problem }); return; }

    const num = (s: string) => { const n = Number(s); return s.trim() !== '' && Number.isFinite(n) ? n : 0; };
    const opt = (s: string) => { const n = Number(s); return s.trim() !== '' && Number.isFinite(n) ? n : undefined; };
    setBusy(true);
    try {
      if (ICU.mode === 'live') {
        const ok = await ICU.addVentilatorLive(patient.id, {
          mode: f.mode.trim(), rate: num(f.rate), fio2: num(f.fio2), ie: f.ie.trim() || '1:2', ps: num(f.ps), vt: num(f.vt),
          peep: opt(f.peep), plateau: opt(f.plateau), pao2: opt(f.pao2),
        });
        // Not saved (the reason was shown): keep the sheet so nothing has to be retyped.
        if (!ok) return;
      } else {
        patient.ventilator.unshift({
          id: 'vn' + Date.now(), t: new Date(), mode: f.mode, rate: num(f.rate), fio2: num(f.fio2), peep: num(f.peep),
          vt: num(f.vt), ps: num(f.ps), ie: f.ie || '1:2', plateau: opt(f.plateau) ?? null, pao2: opt(f.pao2) ?? null,
        });
        ICU.pushToast({ tone: 'ok', msg: tr('venttab.recordedDemo', 'Settings recorded (demo)') });
        ICU.bump();
      }
      setShowAdd(false);
      setF(EMPTY);
    } finally { setBusy(false); }
  };

  // ── Derived values from the latest record ──
  const pf = latest ? pfRatio(latest.pao2, latest.fio2) : null;
  const band = oxygenationBand(pf);
  const dp = latest ? drivingPressure(latest.plateau, latest.peep) : null;
  const compliance = latest ? staticCompliance(latest.vt, latest.plateau, latest.peep) : null;
  const pbw = predictedBodyWeight(patient.heightCm, patient.gender);
  const vtKg = latest ? vtPerKgPbw(latest.vt, pbw) : null;
  const target = vtTargetRange(pbw);
  const bandLabel: Record<string, string> = {
    normal: tr('vent.bandNormal'), mild: tr('vent.bandMild'), moderate: tr('vent.bandModerate'), severe: tr('vent.bandSevere'),
  };
  const bandTone = band === 'normal' ? 'ok' : band === 'mild' ? 'warn' : band ? 'crit' : 'muted';

  const Metric = ({ label, value, unit, flag, hint }: { label: string; value: string | null; unit?: string; flag?: boolean; hint?: string }) => (
    <View style={{ width: '47%', paddingVertical: 6 }}>
      <Text style={{ fontSize: 9, fontWeight: '700', color: t.ink3, letterSpacing: 1 }}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '700', color: value == null ? t.ink4 : flag ? t.critFg : t.ink }}>
        {value ?? '—'}{value != null && unit ? <Text style={{ fontSize: 11, fontWeight: '500', color: t.ink3 }}> {unit}</Text> : null}
      </Text>
      {hint ? <Text style={{ fontSize: 10, color: flag ? t.critFg : t.ink3 }}>{hint}</Text> : null}
    </View>
  );

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{tr('tab.ventilator', 'Ventilator')}</Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>{settings.length} {settings.length === 1 ? tr('venttab.changeRecorded', 'setting change recorded') : tr('venttab.changesRecorded', 'setting changes recorded')}</Text>
        </View>
        <Button size="sm" variant="primary" icon="plus" onPress={() => setShowAdd(true)}>{tr('venttab.new', 'New')}</Button>
      </View>

      {latest && (
        <Card>
          <CardHead title={tr('venttab.current', 'Current settings')} subtitle={`${fmtDate(latest.t)} · ${fmtTime(latest.t)}`} icon="wind" iconTone="info" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
            {[
              [tr('venttab.mode', 'Mode'), latest.mode], [tr('venttab.rate', 'Rate'), `${latest.rate}`], ['FiO₂', `${latest.fio2}%`],
              ['Vₜ', `${latest.vt} mL`], ['PS', `${latest.ps}`], ['I:E', latest.ie],
              ['PEEP', latest.peep ? `${latest.peep}` : '—'],
              ['Pplat', latest.plateau != null ? `${latest.plateau}` : '—'],
              ['PaO₂', latest.pao2 != null ? `${latest.pao2}` : '—'],
            ].map(([l, v]) => (
              <View key={l} style={{ width: '30%' }}>
                <Text style={{ fontSize: 9, fontWeight: '700', color: t.ink3, letterSpacing: 1 }}>{l}</Text>
                <Text style={{ fontSize: 18, fontWeight: '700', color: t.ink }}>{v}</Text>
              </View>
            ))}
          </View>
        </Card>
      )}

      {latest && (
        <Card>
          <CardHead title={tr('vent.derivedTitle')} subtitle={tr('vent.derivedSubtitle')} icon="activity" iconTone="info"
            right={band ? <Pill tone={bandTone}>{bandLabel[band]}</Pill> : undefined} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Metric label="P/F" value={pf != null ? String(pf) : null} unit="mmHg"
              hint={pf == null ? tr('vent.needPao2') : undefined} flag={band === 'moderate' || band === 'severe'} />
            <Metric label={tr('vent.drivingPressure')} value={dp != null ? String(dp) : null} unit="cmH₂O"
              flag={dp != null && dp > DRIVING_PRESSURE_LIMIT}
              hint={dp == null ? tr('vent.needPlateauPeep') : dp > DRIVING_PRESSURE_LIMIT ? `> ${DRIVING_PRESSURE_LIMIT}` : undefined} />
            <Metric label={tr('vent.compliance')} value={compliance != null ? String(compliance) : null} unit="mL/cmH₂O" />
            <Metric label={tr('vent.plateau')} value={latest.plateau != null ? String(latest.plateau) : null} unit="cmH₂O"
              flag={latest.plateau != null && latest.plateau > PLATEAU_PRESSURE_LIMIT}
              hint={latest.plateau != null && latest.plateau > PLATEAU_PRESSURE_LIMIT ? `> ${PLATEAU_PRESSURE_LIMIT}` : undefined} />
            <Metric label={tr('vent.vtPerKg')} value={vtKg != null ? String(vtKg) : null} unit="mL/kg"
              flag={vtKg != null && vtKg > VT_PER_KG_UPPER}
              hint={pbw == null ? tr('vent.needHeight') : vtKg != null && vtKg > VT_PER_KG_UPPER ? `> ${VT_PER_KG_UPPER}` : undefined} />
            <Metric label={tr('vent.pbw')} value={pbw != null ? String(pbw) : null} unit="kg"
              hint={target ? `${tr('vent.target')} ${target.low}–${target.high} mL` : undefined} />
          </View>
          <Text style={{ fontSize: 10, color: t.ink4, marginTop: 6 }}>{tr('vent.disclaimer')}</Text>
        </Card>
      )}

      <Card tight>
        <CardHead title={tr('venttab.history', 'History')} subtitle={`${settings.length} ${tr('signoff.entries', 'entries')}`} icon="clock" />
        {settings.length === 0
          ? <Text style={{ textAlign: 'center', fontSize: 13, color: t.ink3, paddingVertical: 16 }}>{tr('venttab.none', 'No ventilator settings recorded.')}</Text>
          : <View>
              <View style={[styles.row, { borderBottomColor: t.line, borderBottomWidth: 1 }]}>
                <Text style={[styles.th, { color: t.ink3, flex: 1.4 }]}>{tr('lines.insertedTime', 'Time')}</Text>
                <Text style={[styles.th, { color: t.ink3, flex: 1.2 }]}>{tr('venttab.modeRate', 'Mode/Rate')}</Text>
                <Text style={[styles.th, { color: t.ink3, width: 40 }]}>FiO₂</Text>
                <Text style={[styles.th, { color: t.ink3, width: 36 }]}>PEEP</Text>
                <Text style={[styles.th, { color: t.ink3, width: 56 }]}>Vₜ/PS</Text>
                <Text style={[styles.th, { color: t.ink3, width: 36 }]}>P/F</Text>
              </View>
              {settings.map(s => {
                const rowPf = pfRatio(s.pao2, s.fio2);
                return (
                  <View key={s.id} style={[styles.row, { borderTopColor: t.line, borderTopWidth: 1 }]}>
                    <Text style={[styles.td, { color: t.ink2, flex: 1.4 }]}>{fmtDate(s.t)} {fmtTime(s.t)}</Text>
                    <Text style={[styles.td, { color: t.ink, flex: 1.2, fontWeight: '600' }]}>{s.mode}/{s.rate}</Text>
                    <Text style={[styles.td, { color: t.ink2, width: 40 }]}>{s.fio2}%</Text>
                    <Text style={[styles.td, { color: t.ink2, width: 36 }]}>{s.peep ? s.peep : '—'}</Text>
                    <Text style={[styles.td, { color: t.ink2, width: 56 }]}>{s.vt}/{s.ps}</Text>
                    <Text style={[styles.td, { color: t.ink2, width: 36 }]}>{rowPf ?? '—'}</Text>
                  </View>
                );
              })}
            </View>
        }
      </Card>

      <Sheet open={showAdd} onClose={() => !busy && setShowAdd(false)} title={tr('venttab.newTitle', 'New ventilator settings')}
        footer={<>
          <Button variant="outline" onPress={() => setShowAdd(false)} disabled={busy}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" icon="check" onPress={save} loading={busy} disabled={busy}>{tr('venttab.record', 'Record')}</Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <View>
            <Text style={styles.pickLabel}>{tr('venttab.mode', 'Mode')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {VENT_MODES.map(m => {
                const on = f.mode === m;
                return (
                  <Button key={m} size="xs" variant="outline"
                    style={{ borderColor: on ? t.accent : t.line2, backgroundColor: on ? t.accentSoft : undefined }}
                    textStyle={{ color: on ? t.accentInk : t.ink2 }}
                    onPress={() => setF(p => ({ ...p, mode: m }))}>{m}</Button>
                );
              })}
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {([
              ['rate', tr('venttab.rateField', 'Rate (/min)')], ['fio2', 'FiO₂ (%) *'], ['peep', 'PEEP (cmH₂O)'], ['vt', 'Vₜ (mL)'], ['ps', 'PS (cmH₂O)'], ['ie', 'I:E'],
              ['plateau', tr('vent.plateauField')], ['pao2', tr('vent.pao2Field')],
            ] as const).map(([k, l]) => (
              <View key={k} style={{ width: '47%' }}>
                <Field label={l} value={(f as any)[k]} keyboardType={k === 'ie' ? 'default' : 'decimal-pad'}
                  placeholder={k === 'ie' ? '1:2' : k === 'fio2' ? '21–100' : ''}
                  onChangeText={(txt) => setF(p => ({ ...p, [k]: k === 'ie' ? txt : txt.replace(/[^0-9.]/g, '') }))} />
              </View>
            ))}
          </View>
          <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('vent.formHint')}</Text>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingVertical: 6, alignItems: 'center' },
  th: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  td: { fontSize: 12 },
  pickLabel: { fontSize: 11, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 },
});
