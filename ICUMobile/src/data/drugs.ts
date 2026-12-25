// Drug categorisation + catalog shared across Overview / MAR.

// Vasoactive / inotrope "support" drugs — surfaced in the patient Overview.
export const SUPPORT_DRUGS = [
  'norepinephrine', 'noradrenaline', 'levophed',
  'adrenaline', 'epinephrine',
  'dobutamine',
  'dopamine',
  'milrinone',
  'vasopressin',
  'phenylephrine',
  'dopexamine',
  'levosimendan',
  'isoprenaline', 'isoproterenol',
  'amiodarone', 'cordarone',
];

// Sedation / paralytic infusions — the MAR asks for the current ml/hr rate.
export const SEDATION_INFUSIONS = [
  'propofol',
  'rocuronium',
  'atracurium',
  'remifentanil',
  'midazolam',
];

const norm = (s: string) => (s || '').toLowerCase().trim();

export function isSupportDrug(name: string): boolean {
  const n = norm(name);
  return SUPPORT_DRUGS.some(d => n.includes(d));
}

export function isSedationInfusion(name: string): boolean {
  const n = norm(name);
  return SEDATION_INFUSIONS.some(d => n.includes(d));
}

// Common ICU drugs for the Add-medication suggestions (mirrors the web app).
export const COMMON_ICU_DRUGS: Array<{ name: string; defaultDose: string; defaultRoute: string }> = [
  { name: 'Norepinephrine', defaultDose: '0.05 mcg/kg/min', defaultRoute: 'Infusion' },
  { name: 'Adrenaline', defaultDose: '0.05 mcg/kg/min', defaultRoute: 'Infusion' },
  { name: 'Dobutamine', defaultDose: '5 mcg/kg/min', defaultRoute: 'Infusion' },
  { name: 'Milrinone', defaultDose: '0.375 mcg/kg/min', defaultRoute: 'Infusion' },
  { name: 'Amiodarone', defaultDose: '150 mg', defaultRoute: 'IV' },
  { name: 'Propofol', defaultDose: '10 mg/ml', defaultRoute: 'Infusion' },
  { name: 'Midazolam', defaultDose: '2 mg', defaultRoute: 'Infusion' },
  { name: 'Remifentanil', defaultDose: '0.1 mcg/kg/min', defaultRoute: 'Infusion' },
  { name: 'Rocuronium', defaultDose: '0.6 mg/kg', defaultRoute: 'Infusion' },
  { name: 'Atracurium', defaultDose: '0.5 mg/kg', defaultRoute: 'Infusion' },
  { name: 'Fentanyl', defaultDose: '50 mcg', defaultRoute: 'IV' },
  { name: 'Hydrocortisone', defaultDose: '100 mg', defaultRoute: 'IV' },
  { name: 'Pantoprazole', defaultDose: '40 mg', defaultRoute: 'IV' },
  { name: 'Meropenem', defaultDose: '1 g', defaultRoute: 'IV' },
  { name: 'Piperacillin/Tazobactam', defaultDose: '4.5 g', defaultRoute: 'IV' },
  { name: 'Vancomycin', defaultDose: '1 g', defaultRoute: 'IV' },
  { name: 'Furosemide', defaultDose: '20 mg', defaultRoute: 'IV' },
  { name: 'Insulin Actrapid', defaultDose: '10 units', defaultRoute: 'SC' },
  { name: 'Paracetamol', defaultDose: '1 g', defaultRoute: 'IV' },
  { name: 'Enoxaparin', defaultDose: '40 mg', defaultRoute: 'SC' },
];

export const DRUG_ROUTES = ['IV', 'Infusion', 'PO', 'NG', 'IM', 'SC', 'NEB', 'Intranasal', 'LOCAL', 'EYE_DROP'];

export const DRUG_FREQUENCIES: Array<{ value: string; label: string }> = [
  { value: 'OD (Once Daily)', label: 'OD' },
  { value: 'BD (Twice Daily)', label: 'BD' },
  { value: 'TDS (Thrice Daily)', label: 'TDS' },
  { value: 'QID (Four times)', label: 'QID' },
  { value: '6x/Day (Q4H)', label: 'Q4H' },
  { value: 'Infusion', label: 'Infusion' },
  { value: 'Once Only', label: 'Once Only' },
];

// ── Dose frequency and schedule ─────────────────────────
// The logic lives in src/shared/dosing (one copy for the web app, this app and
// the server). These exports keep the names the screens already use.
import {
  firstGivenAt as sharedFirstGivenAt,
  type MedicationLike,
} from '../shared/dosing';

export {
  freqTimesPerDay, freqDisplay, doseSchedule, overdueDose, isInfusionPaused, isInfusion,
  formatMinutes, dosePerKg, STATUS_PAUSED, STATUS_RESUMED,
} from '../shared/dosing';

// Earliest "Given" entry of a drug's history (rows here use `t` for the time).
export function firstGivenAt(history?: Array<{ status: string; t: string | Date }>): Date | undefined {
  return sharedFirstGivenAt((history || []).map(h => ({ status: h.status, timestamp: h.t })));
}

// A medication as shown in the app → the shape the shared dosing logic expects.
// `history` is newest first, which is what the shared functions rely on.
export function asDosing(m: {
  route: string; freq: string; active: boolean; startedAt: Date | string;
  history: Array<{ status: string; t: Date | string; dose?: string }>;
}): MedicationLike {
  return {
    route: m.route,
    frequency: m.freq,
    isActive: m.active,
    startedAt: m.startedAt,
    administrations: (m.history || []).map(h => ({ status: h.status, timestamp: h.t, dose: h.dose })),
  };
}
