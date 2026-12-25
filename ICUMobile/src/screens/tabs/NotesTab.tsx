import React, { useState } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, Patient } from '../../data/mockICU';
import { Card } from '../../components/Card';
import { Pill, PillTone } from '../../components/Pill';
import { Button } from '../../components/Button';
import { TabRail } from '../../components/Tabs';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import { useT } from '../../i18n';

const TYPE_TONES: Record<string, PillTone> = {
  ADMISSION: 'accent', PROGRESS: 'info', PROCEDURE: 'crit',
  NURSING: 'ok', CONSULT: 'warn',
};
// Display labels for the note types; the type value itself is what is saved.
const TYPE_KEYS: Record<string, string> = {
  ADMISSION: 'notestab.typeAdmission', PROGRESS: 'notestab.typeProgress', PROCEDURE: 'notestab.typeProcedure',
  NURSING: 'notestab.typeNursing', CONSULT: 'notestab.typeConsult', DISCHARGE: 'notestab.typeDischarge',
};

export function NotesTab({ patient }: { patient: Patient }) {
  const t = useTokens();
  const ICU = useICU();
  const { t: tr, ago } = useT();
  const [showNew, setShowNew] = useState(false);
  const [filter, setFilter] = useState('all');
  const [noteType, setNoteType] = useState('PROGRESS');
  const [noteTitle, setNoteTitle] = useState('Day Progress');
  const [noteContent, setNoteContent] = useState('Subjective:\n\nObjective:\n\nAssessment:\n\nPlan:');
  // Ward rounds have their own tab, so they are left out here (both the new
  // ROUND type and the older progress notes marked as rounds).
  const notes = patient.notes.filter(n => n.type !== 'ROUND' && n.kind !== 'ROUND');
  const filtered = filter === 'all' ? notes : notes.filter(n => n.type === filter);

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: t.ink }}>{tr('notestab.title', 'Clinical Notes')}</Text>
          <Text style={{ fontSize: 11, color: t.ink3 }}>{notes.length} {notes.length === 1 ? tr('notestab.note', 'note') : tr('notestab.notes', 'notes')}</Text>
        </View>
        <Button size="sm" variant="primary" icon="plus" onPress={() => setShowNew(true)}>{tr('notestab.new', 'New')}</Button>
      </View>

      <TabRail value={filter} onChange={setFilter} items={[
        { value: 'all', label: tr('notestab.all', 'All') },
        { value: 'ADMISSION', label: tr('notestab.admission', 'Admission') },
        { value: 'PROGRESS', label: tr('notestab.progress', 'Progress') },
        { value: 'PROCEDURE', label: tr('notestab.procedure', 'Procedure') },
        { value: 'NURSING', label: tr('tab.nursing', 'Nursing') },
      ]} />

      {filtered.length === 0
        ? <Card><Text style={{ textAlign: 'center', fontSize: 13, color: t.ink3, paddingVertical: 16 }}>
            {tr('notestab.empty', 'No notes. Start with an admission or progress note.')}
          </Text></Card>
        : <View style={{ gap: 10 }}>
            {filtered.map(n => (
              <Card key={n.id} tight style={{ padding: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  <Pill tone={TYPE_TONES[n.type] || 'muted'}>{TYPE_KEYS[n.type] ? tr(TYPE_KEYS[n.type], n.type) : n.type}</Pill>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: t.ink }}>{n.title}</Text>
                  <Text style={{ marginLeft: 'auto', fontSize: 10, color: t.ink3 }}>{ago(n.t)}</Text>
                </View>
                <Text style={{
                  fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                  fontSize: 12, color: t.ink2, lineHeight: 18,
                }}>{n.content}</Text>
                <Text style={{ fontSize: 11, color: t.ink3, marginTop: 8 }}>{n.by} · {n.role}</Text>
              </Card>
            ))}
          </View>
      }

      <Sheet open={showNew} onClose={() => setShowNew(false)} title={tr('notestab.newTitle', 'New note')}
        footer={<>
          <Button variant="outline" onPress={() => setShowNew(false)}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" onPress={async () => {
            setShowNew(false);
            if (ICU.mode === 'live') {
              await ICU.createNoteLive(patient.id, { type: noteType, title: noteTitle, content: noteContent });
            } else {
              ICU.pushToast({ tone: 'ok', msg: tr('notestab.savedDemo', 'Note saved (demo)') });
            }
          }}>{tr('btn.save', 'Save')}</Button>
        </>}
      >
        <View style={{ gap: 10 }}>
          <Field label={tr('lines.type', 'Type')} value={noteType} onChangeText={setNoteType} />
          <Field label={tr('notestab.titleField', 'Title')} value={noteTitle} onChangeText={setNoteTitle} />
          <Field label={tr('notestab.content', 'Content')}
            multiline numberOfLines={6}
            value={noteContent}
            onChangeText={setNoteContent}
            style={{ minHeight: 160, textAlignVertical: 'top' }}
          />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({});
