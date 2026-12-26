import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Linking } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, fmtTime, Patient, IOEntry } from '../../data/mockICU';
import { Card, CardHead } from '../../components/Card';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { PrintIntervalPicker, filterByInterval, intervalLabel, PrintInterval } from '../../components/PrintIntervalPicker';
import * as api from '../../api/endpoints';
import { getFileUrl } from '../../api/config';
import { useT } from '../../i18n';
import { fluidSummary, formatBalance } from '../../shared/fluid';
import type { FluidPeriod } from '../../shared/fluid';
import { IO_AMOUNT_LIMIT, limitProblem } from '../../shared/ranges';

// Categories mirror the desktop webapp's I/O form.
const IO_CATEGORIES: Record<'IN' | 'OUT', string[]> = {
  IN: ['IV Fluid', 'PO Intake', 'Blood Product', 'Enteral Feed'],
  OUT: ['Urine', 'Stool', 'NG Output', 'Drain'],
};
// Display labels for the saved category values above (the value itself is what is stored).
const IO_CATEGORY_KEYS: Record<string, string> = {
  'IV Fluid': 'iotab.catIvFluid', 'PO Intake': 'iotab.catPoIntake', 'Blood Product': 'iotab.catBlood', 'Enteral Feed': 'iotab.catEnteral',
  'Urine': 'io.urine', 'Stool': 'iotab.catStool', 'NG Output': 'iotab.catNg', 'Drain': 'iotab.catDrain',
};

export function IOTab({ patient }: { patient: Patient }) {
  const t = useTokens();
  const ICU = useICU();
  const [showAdd, setShowAdd] = useState(false);
  const [ioType, setIoType] = useState<'IN' | 'OUT'>('IN');
  const [ioCategory, setIoCategory] = useState(IO_CATEGORIES.IN[0]);
  const [ioAmount, setIoAmount] = useState('');
  const [ioNotes, setIoNotes] = useState('');
  const [showPrint, setShowPrint] = useState(false);
  const [printBusy, setPrintBusy] = useState(false);
  const [printInterval, setPrintInterval] = useState<PrintInterval>(12);
  const [customHours, setCustomHours] = useState('');
  const [saving, setSaving] = useState(false);
  const { t: tr } = useT();
  const catLabel = (cat: string) => (IO_CATEGORY_KEYS[cat] ? tr(IO_CATEGORY_KEYS[cat], cat) : cat);
  // When switching Input/Output, snap category to the first valid one for that type.
  const selectType = (next: 'IN' | 'OUT') => {
    setIoType(next);
    setIoCategory(IO_CATEGORIES[next][0]);
  };

  const printCount = filterByInterval(patient.io, printInterval).length;

  // ── Print I/O chart → host HTML on server → open http URL in browser ──
  const handlePrint = async () => {
    setPrintBusy(true);
    try {
      const windowed = filterByInterval(patient.io, printInterval);
      const label = intervalLabel(printInterval);
      const html = buildIOReportHtml(patient, windowed, label);
      const hosted = await api.hostReport(html, `io-${patient.mrn || patient.id}`);
      await Linking.openURL(getFileUrl(hosted.url));
      setShowPrint(false);
      ICU.pushToast({ tone: 'info', msg: tr('vitaltab.openedReport', 'Opened report — tap ⋮ → Print → Save as PDF') });
    } catch (e: any) {
      ICU.pushToast({ tone: 'crit', msg: e?.message || tr('vitaltab.printFailed', 'Print failed') });
    } finally {
      setPrintBusy(false);
    }
  };
  // Balances for the standard periods: this shift, the previous one, the last
  // 24 hours, the chart day (07:00–07:00) and the whole stay.
  const periods = useMemo(() => {
    const list = fluidSummary(
      patient.io.map(e => ({ type: e.type, amount: e.amount, timestamp: e.t, category: e.cat })),
      new Date(),
      { weightKg: patient.weightKg, admittedAt: patient.admittedAt },
    );
    const by: Record<string, FluidPeriod> = {};
    list.forEach(p => { by[p.key] = p; });
    return by;
  }, [patient.io, patient.weightKg, patient.admittedAt]);
  const shift = periods.shift;
  const balance = { in12h: shift.totals.input, out12h: shift.totals.output };
  const net = shift.totals.balance;
  const hhmm = (d?: Date) => d ? fmtTime(d) : '';
  const periodLabel = (p: FluidPeriod): string => {
    switch (p.key) {
      case 'previousShift': return `${tr('io.previousShift')} · ${p.shiftType === 'DAY' ? tr('shift.day') : tr('shift.night')}`;
      case 'last24h': return tr('io.last24h');
      case 'chartDay': return `${tr('io.chartDay')} · 07:00`;
      case 'cumulative': return tr('io.wholeStay');
      default: return tr('io.thisShift');
    }
  };

  const grouped = useMemo(() => {
    const ins: Record<string, number> = {};
    const outs: Record<string, number> = {};
    patient.io.forEach(e => {
      const m = e.type === 'IN' ? ins : outs;
      m[e.cat] = (m[e.cat] || 0) + e.amount;
    });
    return { ins, outs };
  }, [patient.io]);

  return (
    <View style={{ gap: 12 }}>
      {/* Headline balance */}
      <Card>
        <CardHead title={`${tr('io.thisShift')} · ${shift.shiftType === 'DAY' ? tr('shift.day') : tr('shift.night')}`}
          subtitle={`${hhmm(shift.window.start)} – ${hhmm(shift.window.end)}`} icon="droplet" iconTone="info"
          right={<View style={{ flexDirection: 'row', gap: 6 }}>
            <Button size="icon-sm" variant="outline" icon="printer" onPress={() => setShowPrint(true)} />
            <Button size="icon-sm" variant="outline" icon="plus" onPress={() => setShowAdd(true)} />
          </View>}
        />
        <View style={{ alignItems: 'center', paddingVertical: 12 }}>
          <Text style={{
            fontSize: 56, fontWeight: '700',
            color: net > 0 ? t.sigSpo : t.sigTemp,
            letterSpacing: -1,
          }}>
            {net > 0 ? '+' : ''}{net}
          </Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>ml</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
          <View style={[styles.bigStat, { backgroundColor: t.sigSpo + '14' }]}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: t.sigSpo, letterSpacing: 1 }}>{tr('iotab.in', 'IN')}</Text>
            <Text style={{ fontSize: 22, fontWeight: '700', color: t.sigSpo }}>{balance.in12h}</Text>
            <Text style={{ fontSize: 10, color: t.ink3 }}>ml</Text>
          </View>
          <View style={[styles.bigStat, { backgroundColor: t.sigTemp + '14' }]}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: t.sigTemp, letterSpacing: 1 }}>{tr('iotab.out', 'OUT')}</Text>
            <Text style={{ fontSize: 22, fontWeight: '700', color: t.sigTemp }}>{balance.out12h}</Text>
            <Text style={{ fontSize: 10, color: t.ink3 }}>ml</Text>
          </View>
        </View>
        <View style={[styles.barTrack, { backgroundColor: t.surface3 }]}>
          <View style={{ flex: balance.in12h, backgroundColor: t.sigSpo }} />
          <View style={{ flex: balance.out12h, backgroundColor: t.sigTemp }} />
        </View>
        {shift.urineMlKgHr != null && (
          <Text style={{ fontSize: 11, marginTop: 8, color: shift.urineMlKgHr < 0.5 ? t.critFg : t.ink3, fontWeight: shift.urineMlKgHr < 0.5 ? '700' : '400' }}>
            {tr('io.urine')} {shift.urineMlKgHr} mL/kg/h
          </Text>
        )}
      </Card>

      {/* The other standard periods */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {(['previousShift', 'last24h', 'chartDay', 'cumulative'] as const).map(key => {
          const p = periods[key];
          if (!p) return null;
          const positive = p.totals.balance > 0;
          return (
            <View key={key} style={{ width: '47.5%', flexGrow: 1, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
              <Text style={{ fontSize: 10, fontWeight: '700', color: t.ink3, letterSpacing: 0.5, textTransform: 'uppercase' }} numberOfLines={1}>{periodLabel(p)}</Text>
              <Text style={{ fontSize: 20, fontWeight: '700', color: p.totals.balance === 0 ? t.ink3 : positive ? t.sigSpo : t.sigTemp, marginTop: 2 }}>
                {formatBalance(p.totals.balance)}
              </Text>
              <Text style={{ fontSize: 11, color: t.ink3 }}>↓ {p.totals.input} · ↑ {p.totals.output} mL</Text>
              {p.urineMlKgHr != null && (
                <Text style={{ fontSize: 11, color: p.urineMlKgHr < 0.5 ? t.critFg : t.ink3, fontWeight: p.urineMlKgHr < 0.5 ? '700' : '400' }}>
                  {tr('io.urine')} {p.urineMlKgHr} mL/kg/h
                </Text>
              )}
            </View>
          );
        })}
      </View>
      {patient.weightKg == null && (
        <Text style={{ fontSize: 11, color: t.ink3 }}>{tr('io.needWeight')}</Text>
      )}

      {/* Breakdown */}
      <Card tight>
        <CardHead title={tr('iotab.breakdown', 'Breakdown')} subtitle={tr('iotab.byCategory', 'By category')} icon="filter" />
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: t.sigSpo, letterSpacing: 1, marginBottom: 4 }}>↑ {tr('iotab.intake', 'INTAKE')}</Text>
            {Object.keys(grouped.ins).length === 0 ? <Text style={{ fontSize: 12, color: t.ink3 }}>—</Text>
              : Object.entries(grouped.ins).map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12, color: t.ink2 }}>{catLabel(k)}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '500', color: t.ink }}>{v}</Text>
                </View>
              ))
            }
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: t.sigTemp, letterSpacing: 1, marginBottom: 4 }}>↓ {tr('iotab.output', 'OUTPUT')}</Text>
            {Object.keys(grouped.outs).length === 0 ? <Text style={{ fontSize: 12, color: t.ink3 }}>—</Text>
              : Object.entries(grouped.outs).map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12, color: t.ink2 }}>{catLabel(k)}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '500', color: t.ink }}>{v}</Text>
                </View>
              ))
            }
          </View>
        </View>
      </Card>

      {/* Entries */}
      <Card tight>
        <CardHead title={tr('iotab.entries', 'Entries')} subtitle={`${patient.io.length} ${tr('iotab.recorded', 'recorded')}`} icon="clipboard" />
        {patient.io.length === 0
          ? <Text style={{ textAlign: 'center', fontSize: 13, color: t.ink3, paddingVertical: 16 }}>{tr('iotab.noEntries', 'No I/O entries recorded.')}</Text>
          : <View style={{ gap: 6 }}>
              {[...patient.io].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime()).map(e => (
                <View key={e.id} style={[styles.entryRow, { borderTopColor: t.line }]}>
                  <View style={{
                    width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: (e.type === 'IN' ? t.sigSpo : t.sigTemp) + '24',
                  }}>
                    <Icon name={e.type === 'IN' ? 'arrowDown' : 'arrowUp'} size={14}
                      color={e.type === 'IN' ? t.sigSpo : t.sigTemp} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 12, fontWeight: '500', color: t.ink }} numberOfLines={1}>{catLabel(e.cat)}</Text>
                    <Text style={{ fontSize: 10, color: t.ink3 }} numberOfLines={1}>{fmtTime(e.t)} · {e.notes || '—'}</Text>
                  </View>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: e.type === 'IN' ? t.sigSpo : t.sigTemp }}>
                    {e.type === 'IN' ? '+' : '−'}{e.amount}<Text style={{ fontSize: 10, opacity: 0.7 }}> ml</Text>
                  </Text>
                </View>
              ))}
            </View>
        }
      </Card>

      <Sheet open={showAdd} onClose={() => !saving && setShowAdd(false)} title={tr('iotab.newEntry', 'New I/O entry')}
        footer={<>
          <Button variant="outline" onPress={() => setShowAdd(false)} disabled={saving}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" loading={saving} disabled={saving} onPress={async () => {
            const amt = Number(ioAmount);
            if (ioAmount.trim() === '' || !Number.isFinite(amt) || amt <= 0) {
              ICU.pushToast({ tone: 'crit', msg: tr('iotab.enterAmount', 'Enter a valid amount') });
              return;
            }
            const problem = limitProblem(amt, IO_AMOUNT_LIMIT);
            if (problem) { ICU.pushToast({ tone: 'crit', msg: problem }); return; }
            setSaving(true);
            try {
              if (ICU.mode === 'live') {
                const outcome = await ICU.addIOLive(patient.id, { type: ioType, category: ioCategory, amount: amt, notes: ioNotes });
                // Not saved (the reason was shown): keep the sheet so nothing has to be retyped.
                if (outcome === 'failed') return;
              } else {
                ICU.pushToast({ tone: 'ok', msg: tr('iotab.recordedDemo', 'Entry recorded (demo)') });
              }
              setShowAdd(false);
              setIoAmount(''); setIoNotes('');
            } finally {
              setSaving(false);
            }
          }}>{tr('btn.save', 'Save')}</Button>
        </>}
      >
        <View style={{ gap: 10 }}>
          <View>
            <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink3, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>{tr('lines.type', 'Type')}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Button
                variant="outline"
                style={{ flex: 1, backgroundColor: ioType === 'IN' ? t.surface2 : undefined, borderColor: ioType === 'IN' ? t.sigSpo : t.line2 }}
                icon="arrowDown" color={t.sigSpo}
                onPress={() => selectType('IN')}
              >{tr('iotab.inputType', 'Input')}</Button>
              <Button
                variant="outline"
                style={{ flex: 1, backgroundColor: ioType === 'OUT' ? t.surface2 : undefined, borderColor: ioType === 'OUT' ? t.sigTemp : t.line2 }}
                icon="arrowUp" color={t.sigTemp}
                onPress={() => selectType('OUT')}
              >{tr('iotab.outputType', 'Output')}</Button>
            </View>
          </View>
          <View>
            <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink3, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>{tr('iotab.category', 'Category')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {IO_CATEGORIES[ioType].map(cat => {
                const on = ioCategory === cat;
                const tint = ioType === 'IN' ? t.sigSpo : t.sigTemp;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setIoCategory(cat)}
                    style={{
                      paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10,
                      borderWidth: 1,
                      borderColor: on ? tint : t.line2,
                      backgroundColor: on ? tint + '1f' : t.surface,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: on ? t.ink : t.ink2 }}>{catLabel(cat)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Field label={tr('iotab.amount', 'Amount')} unit="mL" placeholder={tr('iotab.eg250', 'e.g. 250')} keyboardType="numeric" value={ioAmount} onChangeText={setIoAmount} />
          <Field label={tr('lines.notes', 'Notes')} placeholder={tr('common.optional', 'Optional')} multiline numberOfLines={2} style={{ minHeight: 60, textAlignVertical: 'top' }} value={ioNotes} onChangeText={setIoNotes} />
        </View>
      </Sheet>

      {/* Print I/O chart → hosted HTML report → Print / Save-as-PDF */}
      <Sheet open={showPrint} onClose={() => !printBusy && setShowPrint(false)} title={tr('iotab.printTitle', 'Print I/O chart')}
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
            <Text style={{ fontWeight: '700' }}>{printCount}</Text> {printCount === 1 ? tr('iotab.entry', 'entry') : tr('signoff.entries', 'entries')} {tr('vitaltab.inRangeOpens', 'in range · opens as an A4 report in your browser.')}
          </Text>
          <Text style={{ fontSize: 12, color: t.ink3 }}>
            {tr('vitaltab.onceOpens', 'Once it opens, tap the menu (⋮)')} {tr('vitaltab.arrow', '→')} <Text style={{ fontWeight: '700' }}>{tr('vitaltab.print', 'Print')}</Text> {tr('vitaltab.arrow', '→')} <Text style={{ fontWeight: '700' }}>{tr('vitaltab.savePdf', 'Save as PDF')}</Text> {tr('vitaltab.orPrinter', 'or your printer.')}
          </Text>
        </View>
      </Sheet>
    </View>
  );
}

// Build a self-contained A4-styled HTML I/O report.
function buildIOReportHtml(patient: Patient, entries: IOEntry[], rangeLabel = 'All records'): string {
  const sorted = [...entries].sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());
  const fmtDT = (d: any) => {
    const date = new Date(d);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
  const totalIn = sorted.filter(e => e.type === 'IN').reduce((a, b) => a + b.amount, 0);
  const totalOut = sorted.filter(e => e.type === 'OUT').reduce((a, b) => a + b.amount, 0);
  const net = totalIn - totalOut;
  const rows = sorted.map(e => `
    <tr>
      <td>${fmtDT(e.t)}</td>
      <td>${e.type === 'IN' ? 'Intake' : 'Output'}</td>
      <td>${esc(e.cat)}</td>
      <td style="text-align:right;color:${e.type === 'IN' ? '#0891b2' : '#ea580c'}">${e.type === 'IN' ? '+' : '−'}${e.amount} ml</td>
      <td>${esc(e.notes || '—')}</td>
    </tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>I/O — ${esc(patient.name)}</title>
<style>
  @page { size: A4; margin: 18mm 14mm; }
  body { font-family: -apple-system, system-ui, sans-serif; color: #0f172a; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .sub { font-size: 12px; color: #64748b; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid #e2e8f0; }
  th { background: #f1f5f9; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: .04em; color: #334155; }
  tr:nth-child(even) td { background: #f8fafc; }
  .meta { display: flex; gap: 24px; font-size: 11px; color: #475569; margin-bottom: 12px; }
  .meta b { color: #0f172a; }
  .totals { display: flex; gap: 16px; margin: 12px 0 16px; }
  .tot { flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; }
  .tot .v { font-size: 20px; font-weight: 700; }
  .tot .l { font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #64748b; }
  .footer { margin-top: 18px; font-size: 10px; color: #94a3b8; }
</style></head>
<body>
  <h1>Fluid Balance (I/O) Report</h1>
  <div class="sub">${esc(patient.name)} · MRN ${esc(patient.mrn)} · Generated ${fmtDT(new Date())}</div>
  <div class="meta">
    <span><b>Range:</b> ${esc(rangeLabel)}</span>
    ${patient.bed ? `<span><b>Bed:</b> ${esc(patient.bed)}</span>` : ''}
    <span><b>Entries:</b> ${sorted.length}</span>
  </div>
  <div class="totals">
    <div class="tot"><div class="l">Intake</div><div class="v" style="color:#0891b2">${totalIn} ml</div></div>
    <div class="tot"><div class="l">Output</div><div class="v" style="color:#ea580c">${totalOut} ml</div></div>
    <div class="tot"><div class="l">Net balance</div><div class="v" style="color:${net >= 0 ? '#0891b2' : '#ea580c'}">${net >= 0 ? '+' : ''}${net} ml</div></div>
  </div>
  <table>
    <thead><tr><th>Time</th><th>Type</th><th>Category</th><th style="text-align:right">Amount</th><th>Notes</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" style="text-align:center;color:#94a3b8;padding:20px">No I/O entries in range</td></tr>'}</tbody>
  </table>
  <div class="footer">ICU Manager — printed from mobile app. Use the browser menu to print or save as PDF.</div>
  <script>setTimeout(function(){ try { window.print(); } catch(e) {} }, 600);</script>
</body></html>`;
}

const styles = StyleSheet.create({
  bigStat: { flex: 1, padding: 10, borderRadius: 10 },
  barTrack: {
    height: 8, borderRadius: 99, overflow: 'hidden',
    flexDirection: 'row', marginTop: 12,
  },
  entryRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 8, borderTopWidth: 1,
  },
});
