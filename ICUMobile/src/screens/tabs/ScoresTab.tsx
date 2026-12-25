import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtDate, fmtTime, Patient } from '../../data/mockICU';
import { Card, CardHead } from '../../components/Card';
import { Pill } from '../../components/Pill';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Checkbox } from '../../components/Checkbox';
import { Chips, GroupLabel } from '../../components/Chips';
import { TabRail } from '../../components/Tabs';
import { useT } from '../../i18n';
import * as api from '../../api/endpoints';
import { isNetworkError } from '../../api/client';
import { apache2, findLabValue, gcsTotal, sofa } from '../../shared/scores';
import type { ChronicHealth, VasopressorLevel } from '../../shared/scores';
import { meanArterialPressure, pfRatio } from '../../shared/vent';
import { fluidTotals } from '../../shared/fluid';
import { ageYears } from '../../shared/time';

// Severity scores for doctors: SOFA and APACHE II. Values are pre-filled from
// what is already charted; every one can be corrected before saving, and the
// server recalculates the total from the values it stores.

type ScoreType = 'SOFA' | 'APACHE2';
type Values = Record<string, string>;
type Sources = Record<string, string>;

const num = (s: string | undefined): number | null => {
  if (s == null || s.trim() === '') return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const str = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? '' : String(n));

// Everything the forms can be pre-filled with, read from the patient's chart.
function fromChart(p: Patient): { values: Values; sources: Sources; ventilated: boolean } {
  const values: Values = {};
  const sources: Sources = {};
  const when = (d: Date | string) => `${fmtDate(d)} ${fmtTime(d)}`;
  const put = (key: string, value: number | null | undefined, source: string) => {
    if (value == null || !Number.isFinite(value)) return;
    values[key] = String(value);
    sources[key] = source;
  };

  // Latest charted observation for each sign (0 means "not taken").
  const vitals = [...p.vitals].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());
  const latest = (pick: (v: typeof vitals[number]) => number | null | undefined) => {
    for (const v of vitals) { const x = pick(v); if (x != null && x !== 0) return { x, t: v.t }; }
    return null;
  };
  const bp = vitals.find(v => v.sys && v.dia);
  if (bp) put('map', meanArterialPressure(bp.sys, bp.dia), when(bp.t));
  const hr = latest(v => v.hr); if (hr) put('heartRate', hr.x, when(hr.t));
  const rr = latest(v => v.rr); if (rr) put('respiratoryRate', rr.x, when(rr.t));
  const temp = latest(v => v.temp); if (temp) put('temperature', temp.x, when(temp.t));
  const withGcs = vitals.find(v => gcsTotal({ eye: v.gcsEye, verbal: v.gcsVerbal, motor: v.gcsMotor, intubated: v.gcsIntubated }) != null);
  if (withGcs) put('gcs', gcsTotal({ eye: withGcs.gcsEye, verbal: withGcs.gcsVerbal, motor: withGcs.gcsMotor, intubated: withGcs.gcsIntubated }), when(withGcs.t));

  // Latest ventilator record.
  const vent = [...p.ventilator].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime())[0];
  if (vent) {
    put('fio2Percent', vent.fio2 || null, when(vent.t));
    put('pao2', vent.pao2, when(vent.t));
    put('pfRatio', pfRatio(vent.pao2, vent.fio2), when(vent.t));
  }

  // Newest lab report that contains each value.
  const labs = [...p.investigations].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());
  const lab = (key: string, as: string = key) => {
    for (const inv of labs) {
      const result = inv.result ?? Object.fromEntries(inv.params.map(([k, v]) => [k, v]));
      const v = findLabValue(result, key);
      if (v != null) { put(as, v, `${inv.title} · ${when(inv.t)}`); return; }
    }
  };
  lab('platelets'); lab('bilirubin'); lab('creatinine'); lab('sodium'); lab('potassium');
  lab('hematocrit'); lab('wbc'); lab('paco2'); lab('ph', 'arterialPh'); lab('bicarbonate');
  if (!values.pao2) lab('pao2');
  if (!values.pfRatio && values.pao2 && values.fio2Percent) {
    put('pfRatio', pfRatio(Number(values.pao2), Number(values.fio2Percent)), sources.pao2 || '');
  }

  // Urine output over the last 24 hours, if any was charted.
  const now = new Date();
  const urine = fluidTotals(
    p.io.map(e => ({ type: e.type, amount: e.amount, timestamp: e.t, category: e.cat })),
    new Date(now.getTime() - 24 * 3_600_000), now,
  ).urine;
  if (urine > 0) put('urineOutputMlDay', urine, 'I/O · 24 h');

  const age = ageYears(p.dob) ?? (p.age || null);
  put('ageYears', age, '');

  return { values, sources, ventilated: !!vent || p.ventilated };
}

export function ScoresTab({ patient, reloadSignal }: { patient: Patient; reloadSignal?: number }) {
  const t = useTokens();
  const ICU = useICU();
  const { t: tr } = useT();
  const live = ICU.mode === 'live';

  const [type, setType] = useState<ScoreType>('SOFA');
  const [values, setValues] = useState<Values>({});
  const [sources, setSources] = useState<Sources>({});
  const [support, setSupport] = useState(false);
  const [vaso, setVaso] = useState<VasopressorLevel>('none');
  const [arf, setArf] = useState(false);
  const [chronic, setChronic] = useState<ChronicHealth>('none');
  const [filling, setFilling] = useState(false);
  const [saving, setSaving] = useState(false);

  const [history, setHistory] = useState<api.RealScore[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const set = (key: string, v: string) => {
    setValues(prev => ({ ...prev, [key]: v.replace(/[^0-9.,\-]/g, '') }));
    // Once typed over, the value is no longer "from the chart".
    setSources(prev => { if (!prev[key]) return prev; const next = { ...prev }; delete next[key]; return next; });
  };

  // Pull the latest charted values into the form.
  const fill = async () => {
    setFilling(true);
    try {
      if (live) {
        await Promise.all([ICU.loadTab(patient.id, 'overview'), ICU.loadTab(patient.id, 'ventilator')]);
      }
      const fresh = useICU.getState().patients.find(p => p.id === patient.id) || patient;
      const chart = fromChart(fresh);
      setValues(chart.values);
      setSources(chart.sources);
      setSupport(chart.ventilated);
    } finally {
      setFilling(false);
    }
  };

  const loadHistory = async () => {
    if (!live) return;
    setLoadingHistory(true);
    try {
      setHistory(await api.getScores(patient.id));
    } catch (e) {
      if (!isNetworkError(e)) ICU.pushToast({ tone: 'crit', msg: (e as Error)?.message || tr('scores.loadFailed') });
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    fill();
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, reloadSignal]);

  const sofaInputs = useMemo(() => ({
    pfRatio: num(values.pfRatio),
    respiratorySupport: support,
    platelets: num(values.platelets),
    bilirubin: num(values.bilirubin),
    map: num(values.map),
    vasopressors: vaso,
    gcs: num(values.gcs),
    creatinine: num(values.creatinine),
    urineOutputMlDay: num(values.urineOutputMlDay),
  }), [values, support, vaso]);

  const apacheInputs = useMemo(() => ({
    temperature: num(values.temperature),
    map: num(values.map),
    heartRate: num(values.heartRate),
    respiratoryRate: num(values.respiratoryRate),
    fio2Percent: num(values.fio2Percent),
    pao2: num(values.pao2),
    paco2: num(values.paco2),
    arterialPh: num(values.arterialPh),
    bicarbonate: num(values.bicarbonate),
    sodium: num(values.sodium),
    potassium: num(values.potassium),
    creatinine: num(values.creatinine),
    acuteRenalFailure: arf,
    hematocrit: num(values.hematocrit),
    wbc: num(values.wbc),
    gcs: num(values.gcs),
    ageYears: num(values.ageYears),
    chronicHealth: chronic,
  }), [values, arf, chronic]);

  const sofaResult = useMemo(() => sofa(sofaInputs), [sofaInputs]);
  const apacheResult = useMemo(() => apache2(apacheInputs), [apacheInputs]);
  const result = type === 'SOFA' ? sofaResult : apacheResult;
  const componentCount = Object.keys(result.components).length;
  const scoredCount = Object.values(result.components).filter(v => v !== null).length;

  // Values that look as if they were entered in another unit.
  const unitHint = (key: string): string | undefined => {
    const v = num(values[key]);
    if (v == null) return undefined;
    if (key === 'creatinine' && v > 15) return tr('scores.hint.creatinine');
    if (key === 'bilirubin' && v > 40) return tr('scores.hint.bilirubin');
    if (key === 'platelets' && v > 1500) return tr('scores.hint.platelets');
    if (key === 'wbc' && v > 200) return tr('scores.hint.wbc');
    if (key === 'hematocrit' && v > 0 && v < 1) return tr('scores.hint.hematocrit');
    if (key === 'gcs' && (v < 3 || v > 15)) return tr('scores.hint.gcs');
    if (key === 'fio2Percent' && v > 0 && v <= 1) return tr('scores.hint.fio2');
    return undefined;
  };

  const save = async () => {
    if (scoredCount === 0) { ICU.pushToast({ tone: 'crit', msg: tr('scores.nothingEntered') }); return; }
    const inputs: Record<string, any> = {};
    Object.entries(type === 'SOFA' ? sofaInputs : apacheInputs).forEach(([k, v]) => { if (v !== null && v !== undefined) inputs[k] = v; });
    setSaving(true);
    try {
      if (live) {
        const saved = await api.saveScore({ patientId: patient.id, type, inputs });
        setHistory(prev => [saved, ...prev]);
        ICU.pushToast({ tone: 'ok', msg: `${type === 'SOFA' ? 'SOFA' : 'APACHE II'} ${saved.total} — ${tr('scores.saved')}` });
      } else {
        setHistory(prev => [{
          id: 'sc' + Date.now(), patientId: patient.id, type, total: result.total, components: result.components, inputs,
          timestamp: new Date().toISOString(), author: { id: ICU.user?.id || '', name: ICU.user?.name || '', role: ICU.user?.role || '' },
        }, ...prev]);
        ICU.pushToast({ tone: 'ok', msg: `${tr('scores.saved')} (demo)` });
      }
    } catch (e) {
      ICU.pushToast({ tone: 'crit', msg: isNetworkError(e) ? tr('common.needsConnection') : ((e as Error)?.message || tr('scores.saveFailed')) });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (deleting) return;
    setDeleting(true);
    try {
      if (live) await api.deleteScore(id);
      setHistory(prev => prev.filter(s => s.id !== id));
      ICU.pushToast({ tone: 'warn', msg: tr('scores.deleted') });
    } catch (e) {
      ICU.pushToast({ tone: 'crit', msg: isNetworkError(e) ? tr('common.needsConnection') : ((e as Error)?.message || tr('scores.saveFailed')) });
    } finally {
      setDeleting(false);
      setConfirmDeleteId(null);
    }
  };

  // One numeric input with its unit, the place the value came from, and a
  // caution when it looks like the wrong unit.
  const input = (key: string, label: string, unit?: string) => {
    const hint = unitHint(key);
    return (
      <View key={key} style={{ width: '47%' }}>
        <Field label={label} unit={unit} value={values[key] ?? ''} keyboardType="numbers-and-punctuation"
          onChangeText={(v) => set(key, v)} />
        {hint
          ? <Text style={{ fontSize: 10, color: t.critFg, marginTop: 2 }}>{hint}</Text>
          : sources[key]
            ? <Text style={{ fontSize: 10, color: t.ink4, marginTop: 2 }} numberOfLines={1}>{sources[key]}</Text>
            : null}
      </View>
    );
  };

  const componentLabel = (key: string) => tr(`scores.c.${key}`);
  const shownHistory = history.filter(s => s.type === type);

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{tr('scores.title')}</Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('scores.subtitle')}</Text>
        </View>
        <Button size="sm" variant="outline" icon="activity" onPress={fill} loading={filling} disabled={filling}>{tr('scores.refill')}</Button>
      </View>

      <TabRail value={type} onChange={(v) => setType(v as ScoreType)} items={[{ value: 'SOFA', label: 'SOFA' }, { value: 'APACHE2', label: 'APACHE II' }]} />

      {/* Live result */}
      <Card style={{ borderColor: t.accent }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ alignItems: 'center', minWidth: 76 }}>
            <Text style={{ fontSize: 44, fontWeight: '700', color: t.accentInk, letterSpacing: -1 }}>{scoredCount ? result.total : '—'}</Text>
            <Text style={{ fontSize: 10, fontWeight: '700', color: t.ink3, letterSpacing: 1 }}>{type === 'SOFA' ? 'SOFA' : 'APACHE II'}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            {Object.entries(result.components).map(([k, v]) => (
              <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 11, color: v === null ? t.ink4 : t.ink2 }} numberOfLines={1}>{componentLabel(k)}</Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: v === null ? t.ink4 : v >= 3 ? t.critFg : t.ink }}>{v === null ? '—' : v}</Text>
              </View>
            ))}
            {type === 'APACHE2' && (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11, color: t.ink2 }}>{tr('scores.c.age')}</Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink }}>{apacheResult.agePoints}</Text>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11, color: t.ink2 }}>{tr('scores.c.chronic')}</Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink }}>{apacheResult.chronicPoints}</Text>
                </View>
              </>
            )}
          </View>
        </View>
        {result.missing.length > 0 && (
          <Text style={{ fontSize: 11, color: t.warnFg, marginTop: 8 }}>
            {tr('scores.notScored')} ({scoredCount}/{componentCount}): {result.missing.map(componentLabel).join(', ')}
          </Text>
        )}
      </Card>

      {/* Inputs */}
      <Card>
        <CardHead title={tr('scores.values')} subtitle={tr('scores.valuesHint')} icon="clipboard" iconTone="muted" />
        {type === 'SOFA' ? (
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {input('pfRatio', 'PaO₂/FiO₂', 'mmHg')}
              {input('platelets', tr('scores.f.platelets'), '×10³/µL')}
              {input('bilirubin', tr('scores.f.bilirubin'), 'mg/dL')}
              {input('map', 'MAP', 'mmHg')}
              {input('gcs', 'GCS', '3–15')}
              {input('creatinine', tr('scores.f.creatinine'), 'mg/dL')}
              {input('urineOutputMlDay', tr('scores.f.urine'), 'mL/24 h')}
            </View>
            <Checkbox checked={support} onChange={setSupport}>{tr('scores.f.support')}</Checkbox>
            <View>
              <GroupLabel>{tr('scores.f.vasopressors')}</GroupLabel>
              <Chips allowClear={false} value={vaso} onChange={(v) => v && setVaso(v as VasopressorLevel)}
                options={[
                  { value: 'none', label: tr('scores.vaso.none') },
                  { value: 'dopamine_le5_or_dobutamine', label: tr('scores.vaso.low') },
                  { value: 'dopamine_gt5_or_epi_ne_le01', label: tr('scores.vaso.mid') },
                  { value: 'dopamine_gt15_or_epi_ne_gt01', label: tr('scores.vaso.high') },
                ]} />
              <Text style={{ fontSize: 10, color: t.ink4, marginTop: 4 }}>{tr('scores.vaso.unit')}</Text>
            </View>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {input('temperature', tr('scores.f.temperature'), '°C')}
              {input('map', 'MAP', 'mmHg')}
              {input('heartRate', tr('scores.f.heartRate'), '/min')}
              {input('respiratoryRate', tr('scores.f.respRate'), '/min')}
              {input('fio2Percent', 'FiO₂', '%')}
              {input('pao2', 'PaO₂', 'mmHg')}
              {input('paco2', 'PaCO₂', 'mmHg')}
              {input('arterialPh', tr('scores.f.ph'))}
              {input('bicarbonate', 'HCO₃', 'mmol/L')}
              {input('sodium', tr('scores.f.sodium'), 'mmol/L')}
              {input('potassium', tr('scores.f.potassium'), 'mmol/L')}
              {input('creatinine', tr('scores.f.creatinine'), 'mg/dL')}
              {input('hematocrit', tr('scores.f.hematocrit'), '%')}
              {input('wbc', 'WBC', '×10³/µL')}
              {input('gcs', 'GCS', '3–15')}
              {input('ageYears', tr('scores.f.age'), tr('scores.f.years'))}
            </View>
            <Text style={{ fontSize: 10, color: t.ink4 }}>{tr('scores.apacheNote')}</Text>
            <Checkbox checked={arf} onChange={setArf}>{tr('scores.f.arf')}</Checkbox>
            <View>
              <GroupLabel>{tr('scores.f.chronic')}</GroupLabel>
              <Chips allowClear={false} value={chronic} onChange={(v) => v && setChronic(v as ChronicHealth)}
                options={[
                  { value: 'none', label: tr('scores.chronic.none') },
                  { value: 'elective_postoperative', label: tr('scores.chronic.elective') },
                  { value: 'nonoperative_or_emergency', label: tr('scores.chronic.emergency') },
                ]} />
            </View>
          </View>
        )}
        <Button variant="primary" icon="check" fullWidth style={{ marginTop: 14 }} onPress={save} loading={saving} disabled={saving || scoredCount === 0}>
          {tr('scores.save')}
        </Button>
        <Text style={{ fontSize: 10, color: t.ink4, marginTop: 8 }}>{tr('scores.disclaimer')}</Text>
      </Card>

      {/* History */}
      <Card tight>
        <CardHead title={tr('scores.history')} subtitle={`${shownHistory.length} ${type === 'SOFA' ? 'SOFA' : 'APACHE II'}`} icon="clock" iconTone="muted" />
        {loadingHistory && history.length === 0
          ? <ActivityIndicator color={t.accent} style={{ paddingVertical: 8 }} />
          : shownHistory.length === 0
            ? <Text style={{ fontSize: 12, color: t.ink3, paddingVertical: 8 }}>{tr('scores.noneSaved')}</Text>
            : shownHistory.map((s, i) => {
              const previous = shownHistory[i + 1];
              const delta = previous ? s.total - previous.total : null;
              const missing = Array.isArray(s.components?.missing) ? (s.components.missing as string[]) : [];
              return (
                <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.line }}>
                  <Text style={{ fontSize: 22, fontWeight: '700', color: t.ink, minWidth: 34, textAlign: 'center' }}>{s.total}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ fontSize: 12, color: t.ink2, fontWeight: '600' }}>{fmtDate(s.timestamp)} {fmtTime(s.timestamp)}</Text>
                      {delta !== null && delta !== 0 && <Pill tone={delta > 0 ? 'crit' : 'ok'}>{delta > 0 ? `+${delta}` : `${delta}`}</Pill>}
                      {missing.length > 0 && <Pill tone="warn">{tr('scores.partial')}</Pill>}
                    </View>
                    <Text style={{ fontSize: 11, color: t.ink3 }} numberOfLines={1}>{s.author?.name || '?'}</Text>
                  </View>
                  {confirmDeleteId === s.id
                    ? <Button size="xs" variant="danger" onPress={() => remove(s.id)} loading={deleting} disabled={deleting}>{tr('scores.confirmDelete')}</Button>
                    : <Button size="xs" variant="ghost" icon="trash" color={t.ink3} onPress={() => setConfirmDeleteId(s.id)} />}
                </View>
              );
            })}
      </Card>
    </View>
  );
}
