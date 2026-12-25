import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useTokens } from '../theme/ThemeContext';
import { useICU, Patient } from '../data/mockICU';
import { Avatar } from '../components/Avatar';
import { Pill } from '../components/Pill';
import { Icon } from '../components/Icon';
import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';
import { Checkbox } from '../components/Checkbox';
import { Field } from '../components/Field';
import { useT } from '../i18n';
import { bmi } from '../shared/vent';
import { cleanAllergyList } from '../shared/allergy';
import { limitProblem, PATIENT_LIMITS } from '../shared/ranges';

interface Props {
  patient: Patient;
  onBack: () => void;
}

export function PatientHeader({ patient, onBack }: Props) {
  const t = useTokens();
  const ICU = useICU();
  const [showCheckin, setShowCheckin] = useState(false);
  const [showDischarge, setShowDischarge] = useState(false);
  const [dischargeBusy, setDischargeBusy] = useState(false);
  const [airway, setAirway] = useState(true);
  const [breathing, setBreathing] = useState(true);
  const [circulation, setCirculation] = useState(true);
  const { t: tr } = useT();

  // Edit weight / height / allergies
  const [showBasics, setShowBasics] = useState(false);
  const [basicsBusy, setBasicsBusy] = useState(false);
  const [bWeight, setBWeight] = useState('');
  const [bHeight, setBHeight] = useState('');
  const [bAllergies, setBAllergies] = useState('');
  const [bNka, setBNka] = useState(false);

  const openBasics = () => {
    setBWeight(patient.weightKg != null ? String(patient.weightKg) : '');
    setBHeight(patient.heightCm != null ? String(patient.heightCm) : '');
    setBAllergies((patient.allergies || []).join(', '));
    setBNka(!!patient.noKnownAllergies);
    setShowBasics(true);
  };

  const saveBasics = async () => {
    const problem = limitProblem(bWeight, PATIENT_LIMITS.weightKg) || limitProblem(bHeight, PATIENT_LIMITS.heightCm);
    if (problem) { ICU.pushToast({ tone: 'crit', msg: problem }); return; }
    const allergies = cleanAllergyList(bAllergies);
    const input = {
      weightKg: bWeight.trim() === '' ? null : Number(bWeight),
      heightCm: bHeight.trim() === '' ? null : Number(bHeight),
      allergies,
      // "No known allergies" cannot stand next to a list of allergies.
      noKnownAllergies: allergies.length ? false : bNka,
    };
    setBasicsBusy(true);
    try {
      if (ICU.mode === 'live') {
        const ok = await ICU.updatePatientBasicsLive(patient.id, input);
        if (!ok) return;
      } else {
        Object.assign(patient, input);
        ICU.bump();
        ICU.pushToast({ tone: 'ok', msg: `${tr('basics.saved')} (${tr('hdr.demo', 'demo')})` });
      }
      setShowBasics(false);
    } finally {
      setBasicsBusy(false);
    }
  };

  const bodyMass = bmi(patient.weightKg, patient.heightCm);
  const allergyList = patient.allergies || [];

  const day = Math.floor((Date.now() - new Date(patient.admittedAt).getTime()) / (24 * 60 * 60_000)) + 1;

  const onDischarge = async () => {
    setDischargeBusy(true);
    try {
      if (ICU.mode === 'live') {
        await ICU.dischargePatientLive(patient.id);
      } else {
        // Demo mode: just stamp locally
        patient.dischargedAt = new Date();
        ICU.bump();
        ICU.pushToast({ tone: 'ok', msg: tr('hdr.dischargedDemo', 'Patient discharged (demo)') });
      }
      setShowDischarge(false);
      onBack();
    } finally {
      setDischargeBusy(false);
    }
  };

  return (
    <View style={[styles.wrap, { backgroundColor: t.surface, borderBottomColor: t.line }]}>
      {/* Top row */}
      <View style={styles.topRow}>
        <Pressable onPress={onBack} hitSlop={10} style={[styles.backBtn]}>
          <Icon name="chevL" size={20} color={t.ink2} />
        </Pressable>
        <Avatar initials={patient.initials} color={patient.color} size="md" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: t.ink, flexShrink: 1 }} numberOfLines={1}>
              {patient.name}
            </Text>
            <Pressable hitSlop={10} onPress={openBasics}><Icon name="edit" size={14} color={t.ink3} /></Pressable>
          </View>
          <Text style={{ fontSize: 10, color: t.ink3 }} numberOfLines={1}>
            {patient.bed} · {patient.mrn} · {patient.age}{patient.gender}
          </Text>
        </View>
        <Pressable hitSlop={6} style={styles.iconBtn}>
          <Icon name="printer" size={16} color={t.ink2} />
        </Pressable>
        <Button size="sm" variant="success" icon="stetho" onPress={() => setShowCheckin(true)}>
          {tr('hdr.checkIn', 'Check-in')}
        </Button>
        <Button size="sm" variant="outline" icon="logout" onPress={() => setShowDischarge(true)}>
          {tr('hdr.discharge', 'Discharge')}
        </Button>
      </View>

      {/* Status pills + day counter */}
      <View style={[styles.bottomZone, { backgroundColor: t.surface, borderTopColor: t.line }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          <Pill tone={patient.code === 'DNR' ? 'warn' : 'crit'}>
            <Icon name="shield" size={10} color={patient.code === 'DNR' ? t.warnFg : t.critFg} />
            <Text style={{ fontSize: 11, fontWeight: '700', color: patient.code === 'DNR' ? t.warnFg : t.critFg, letterSpacing: 0.5 }}>
              {patient.code}
            </Text>
          </Pill>
          <Pill tone={patient.critical ? 'crit' : 'ok'}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: patient.critical ? t.sigHr : t.okLine }} />
            <Text style={{ fontSize: 11, fontWeight: '700', color: patient.critical ? t.critFg : t.okFg, letterSpacing: 0.5 }}>
              {patient.critical ? tr('dash.critical', 'Critical') : tr('dash.stable', 'Stable')}
            </Text>
          </Pill>
          {patient.ventilated && (
            <Pill tone="info">
              <Icon name="wind" size={10} color={t.infoFg} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: t.infoFg, letterSpacing: 0.5 }}>{tr('hdr.vented', 'VENTED')}</Text>
            </Pill>
          )}
          <Text style={{ marginLeft: 'auto', fontSize: 10, color: t.ink3, fontWeight: '600' }}>{tr('lines.day', 'Day')} {day}</Text>
        </View>

        {/* Allergies, weight and height — tap to edit */}
        <Pressable onPress={openBasics} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {allergyList.length > 0 ? (
            <Pill tone="crit">
              <Icon name="alert" size={10} color={t.critFg} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: t.critFg }}>
                {' '}{tr('basics.allergy')}: {allergyList.slice(0, 3).join(', ')}{allergyList.length > 3 ? ` +${allergyList.length - 3}` : ''}
              </Text>
            </Pill>
          ) : patient.noKnownAllergies ? (
            <Pill tone="muted">{tr('basics.nka')}</Pill>
          ) : (
            <Pill tone="warn">{tr('basics.allergiesNotRecorded')}</Pill>
          )}
          <Text style={{ fontSize: 11, color: t.ink3 }}>
            {patient.weightKg != null ? `${patient.weightKg} kg` : tr('basics.noWeight')}
            {patient.heightCm != null ? ` · ${patient.heightCm} cm` : ''}
            {bodyMass != null ? ` · BMI ${bodyMass}` : ''}
          </Text>
        </Pressable>

      </View>

      <Sheet
        open={showBasics}
        onClose={() => !basicsBusy && setShowBasics(false)}
        title={tr('basics.title')}
        footer={<>
          <Button variant="outline" onPress={() => setShowBasics(false)} disabled={basicsBusy}>{tr('btn.cancel')}</Button>
          <Button variant="primary" icon="check" onPress={saveBasics} loading={basicsBusy} disabled={basicsBusy}>{tr('btn.save')}</Button>
        </>}
      >
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label={tr('basics.weight')} value={bWeight} keyboardType="decimal-pad" placeholder="70"
                onChangeText={(v) => setBWeight(v.replace(/[^0-9.]/g, ''))} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label={tr('basics.height')} value={bHeight} keyboardType="decimal-pad" placeholder="170"
                onChangeText={(v) => setBHeight(v.replace(/[^0-9.]/g, ''))} />
            </View>
          </View>
          <Field label={tr('basics.allergies')} value={bAllergies} placeholder={tr('basics.allergiesPlaceholder')}
            autoCapitalize="none" autoCorrect={false}
            onChangeText={(v) => { setBAllergies(v); if (v.trim()) setBNka(false); }} />
          <View style={[styles.checkRow, { backgroundColor: t.surface, borderColor: t.line, opacity: bAllergies.trim() ? 0.5 : 1 }]}>
            <Checkbox checked={bNka && !bAllergies.trim()} onChange={(v) => { if (!bAllergies.trim()) setBNka(v); }}>
              {tr('basics.nka')}
            </Checkbox>
          </View>
          <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('basics.hint')}</Text>
        </View>
      </Sheet>

      <Sheet
        open={showCheckin}
        onClose={() => setShowCheckin(false)}
        title={tr('hdr.bedsideCheckIn', 'Bedside check-in')}
        footer={<>
          <Button variant="outline" onPress={() => setShowCheckin(false)}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="success" icon="check" onPress={() => {
            setShowCheckin(false);
            ICU.pushToast({ tone: 'ok', msg: tr('hdr.checkInRecorded', 'Check-in recorded') });
          }}>{tr('btn.confirm', 'Confirm')}</Button>
        </>}
      >
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 12, color: t.ink3 }}>{tr('hdr.abcHint', 'Quick ABC bedside assessment.')}</Text>
          <View style={[styles.checkRow, { backgroundColor: t.surface, borderColor: t.line }]}>
            <Checkbox checked={airway} onChange={setAirway}>{tr('hdr.airway', 'Airway safe / patent')}</Checkbox>
          </View>
          <View style={[styles.checkRow, { backgroundColor: t.surface, borderColor: t.line }]}>
            <Checkbox checked={breathing} onChange={setBreathing}>{tr('hdr.breathing', 'Breathing / Vent OK')}</Checkbox>
          </View>
          <View style={[styles.checkRow, { backgroundColor: t.surface, borderColor: t.line }]}>
            <Checkbox checked={circulation} onChange={setCirculation}>{tr('hdr.circulation', 'Circulation / Hemodynamics')}</Checkbox>
          </View>
          <Field label={tr('hdr.quickNote', 'Quick note')} placeholder={tr('hdr.optionalNote', 'Optional note…')} multiline numberOfLines={3} style={{ minHeight: 60, textAlignVertical: 'top' }} />
        </View>
      </Sheet>

      <Sheet
        open={showDischarge}
        onClose={() => !dischargeBusy && setShowDischarge(false)}
        title={tr('hdr.dischargePatient', 'Discharge patient')}
        footer={<>
          <Button variant="outline" onPress={() => setShowDischarge(false)} disabled={dischargeBusy}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="danger" icon="logout" onPress={onDischarge} loading={dischargeBusy}>
            {tr('hdr.discharge', 'Discharge')}
          </Button>
        </>}
      >
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 14, color: t.ink2 }}>
            {tr('hdr.discharge', 'Discharge')} <Text style={{ fontWeight: '700', color: t.ink }}>{patient.name}</Text> (MRN {patient.mrn}){tr('hdr.questionMark', '?')}
          </Text>
          <Text style={{ fontSize: 12, color: t.ink3 }}>
            {tr('hdr.dischargeHint', 'The patient will be moved to the Archived tab. Their chart stays accessible from there.')}
          </Text>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: 1 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
  },
  backBtn: {
    width: 32, height: 32, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  iconBtn: {
    width: 32, height: 32, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  bottomZone: {
    padding: 14,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  checkRow: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
});
