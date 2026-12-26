import React, { useState } from 'react';
import { View, Text, StyleSheet, Platform, Image, Pressable, Linking } from 'react-native';
import { launchCamera, launchImageLibrary, Asset, PhotoQuality } from 'react-native-image-picker';
import { useTokens } from '../../theme/ThemeContext';
import { useICU, Patient } from '../../data/mockICU';
import { Card } from '../../components/Card';
import { Pill, PillTone } from '../../components/Pill';
import { Button } from '../../components/Button';
import { TabRail } from '../../components/Tabs';
import { Sheet } from '../../components/Sheet';
import { Field } from '../../components/Field';
import { useT } from '../../i18n';
import { Chips } from '../../components/Chips';
import { Icon } from '../../components/Icon';
import * as api from '../../api/endpoints';
import { getFileUrl } from '../../api/config';
import { NOTE_MAX_PHOTOS, NOTE_TYPES_WITH_PHOTOS, PHOTO_JPEG_QUALITY, PHOTO_MAX_EDGE_PX } from '../../shared/photos';

// Starting text for each note type (the same as the web app).
const TEMPLATES: Record<string, string> = {
  ADMISSION: 'Chief Complaint:\n\nHPI:\n\nPMH:\n\nPlan:',
  PROGRESS: 'Subjective:\n\nObjective:\n\nAssessment:\n\nPlan:',
  PROCEDURE: 'Procedure:\nIndication:\nOperator:\nConsent:\nTechnique:\nComplications:\nResults:',
  NURSING: 'Shift Summary:\n\nSkin/Wound Care:\n\nLines/Drains:',
  CONSULT: 'Reason for Consult:\n\nRecommendations:',
  OTHER: '',
};

// The picker shrinks the photo itself: longest side PHOTO_MAX_EDGE_PX, saved as
// a JPEG — the full-resolution camera image is never uploaded. Patient photos
// are not saved to the phone's own gallery.
const PICK_OPTIONS = {
  mediaType: 'photo' as const,
  maxWidth: PHOTO_MAX_EDGE_PX,
  maxHeight: PHOTO_MAX_EDGE_PX,
  quality: PHOTO_JPEG_QUALITY as PhotoQuality,
  saveToPhotos: false,
  includeExtra: false,
};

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
  const [photos, setPhotos] = useState<Asset[]>([]);
  const [saving, setSaving] = useState(false);
  const takesPhotos = NOTE_TYPES_WITH_PHOTOS.includes(noteType);
  const room = NOTE_MAX_PHOTOS - photos.length;

  const chooseType = (v: string | null) => {
    if (!v) return;
    setNoteType(v);
    setNoteContent(TEMPLATES[v] ?? '');
    if (!NOTE_TYPES_WITH_PHOTOS.includes(v)) setPhotos([]);
  };

  const pick = async (source: 'camera' | 'gallery') => {
    if (room <= 0) return;
    const res = source === 'camera'
      ? await launchCamera(PICK_OPTIONS)
      : await launchImageLibrary({ ...PICK_OPTIONS, selectionLimit: room });
    if (res.didCancel) return;
    if (res.errorCode) { ICU.pushToast({ tone: 'crit', msg: res.errorMessage || tr('notestab.photoFailed', 'Could not get the photo') }); return; }
    const picked = (res.assets || []).filter(a => a.uri).slice(0, room);
    if (picked.length) setPhotos(prev => [...prev, ...picked]);
  };

  const closeNew = () => { setShowNew(false); setPhotos([]); };

  const save = async () => {
    if (ICU.mode !== 'live') {
      closeNew();
      ICU.pushToast({ tone: 'ok', msg: tr('notestab.savedDemo', 'Note saved (demo)') });
      return;
    }
    setSaving(true);
    try {
      const images: string[] = [];
      if (takesPhotos) {
        for (const [i, a] of photos.entries()) {
          ICU.pushToast({ tone: 'info', msg: `${tr('notestab.uploadingPhoto', 'Uploading photo')} ${i + 1}/${photos.length}…` });
          const up = await api.uploadImage({ uri: a.uri!, name: a.fileName || `note-${Date.now()}-${i}.jpg`, type: a.type || 'image/jpeg' });
          images.push(up.url);
        }
      }
      await ICU.createNoteLive(patient.id, {
        type: noteType, title: noteTitle, content: noteContent,
        ...(images.length ? { data: { images } } : {}),
      });
      closeNew();
    } catch (e: any) {
      ICU.pushToast({ tone: 'crit', msg: e?.message || tr('notestab.saveFailed', 'Could not save the note') });
    } finally {
      setSaving(false);
    }
  };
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
                {n.images && n.images.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                    {n.images.map(src => (
                      <Pressable key={src} onPress={() => Linking.openURL(getFileUrl(src)).catch(() => ICU.pushToast({ tone: 'crit', msg: tr('notestab.openFailed', 'Could not open the photo') }))}>
                        <Image source={{ uri: getFileUrl(src) }} style={[styles.thumb, { borderColor: t.line }]} />
                      </Pressable>
                    ))}
                  </View>
                )}
                <Text style={{ fontSize: 11, color: t.ink3, marginTop: 8 }}>{n.by} · {n.role}</Text>
              </Card>
            ))}
          </View>
      }

      <Sheet open={showNew} onClose={() => !saving && closeNew()} title={tr('notestab.newTitle', 'New note')}
        footer={<>
          <Button variant="outline" onPress={closeNew} disabled={saving}>{tr('btn.cancel', 'Cancel')}</Button>
          <Button variant="primary" onPress={save} loading={saving} disabled={saving}>{tr('btn.save', 'Save')}</Button>
        </>}
      >
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 11, fontWeight: '600', color: t.ink3 }}>{tr('lines.type', 'Type')}</Text>
          <Chips value={noteType} onChange={chooseType} allowClear={false} options={[
            { value: 'ADMISSION', label: tr('notestab.admission', 'Admission') },
            { value: 'PROGRESS', label: tr('notestab.progress', 'Progress') },
            { value: 'PROCEDURE', label: tr('notestab.procedure', 'Procedure') },
            { value: 'NURSING', label: tr('tab.nursing', 'Nursing') },
            { value: 'CONSULT', label: tr('notestab.typeConsult', 'Consult') },
            { value: 'OTHER', label: tr('notestab.other', 'Other') },
          ]} />
          <Field label={tr('notestab.titleField', 'Title')} value={noteTitle} onChangeText={setNoteTitle} />
          <Field label={tr('notestab.content', 'Content')}
            multiline numberOfLines={6}
            value={noteContent}
            onChangeText={setNoteContent}
            style={{ minHeight: 160, textAlignVertical: 'top' }}
          />
          {takesPhotos && (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '600', color: t.ink3 }}>
                {tr('notestab.photos', 'Photos')} ({photos.length}/{NOTE_MAX_PHOTOS})
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button size="sm" variant="outline" icon="camera" onPress={() => pick('camera')} disabled={saving || room <= 0}>{tr('notestab.camera', 'Camera')}</Button>
                <Button size="sm" variant="outline" icon="fileText" onPress={() => pick('gallery')} disabled={saving || room <= 0}>{tr('notestab.gallery', 'Gallery')}</Button>
              </View>
              {photos.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {photos.map((a, i) => (
                    <View key={`${a.uri}-${i}`}>
                      <Image source={{ uri: a.uri }} style={[styles.thumb, { borderColor: t.line }]} />
                      <Pressable hitSlop={8} disabled={saving} onPress={() => setPhotos(prev => prev.filter((_, j) => j !== i))}
                        style={[styles.removeBtn, { backgroundColor: t.ink }]}>
                        <Icon name="x" size={12} color={t.surface} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 76, height: 76, borderRadius: 8, borderWidth: 1 },
  removeBtn: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
