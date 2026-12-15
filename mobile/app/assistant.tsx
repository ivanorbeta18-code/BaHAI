import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { canAsk, errorMessage, historyFor, MAX_QUESTION, plainText, type Turn } from '../src/lib/assistant';
import { askBahai, AskError, fileToBase64, transcribeVoice } from '../src/lib/assistant-api';
import { colors, radius, tap } from '../src/theme';

const MAX_RECORD_MS = 90_000;
const RECORDING = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000 };

// Feature 003 "Ask BaHAI": a boarder asks about their own boarding house by typing, speaking or sending a photo.
// The answer is read-only: the assistant cannot change payments or records.
export default function Assistant() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const lang = i18n.language === 'tl' ? 'tl' : 'en';

  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; data: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const abort = useRef<AbortController | null>(null);

  const recorder = useAudioRecorder(RECORDING);
  const rec = useAudioRecorderState(recorder, 500);

  // Stop a long recording by itself, and cancel a running answer when the screen closes.
  useEffect(() => { if (rec.isRecording && rec.durationMillis >= MAX_RECORD_MS) stopRecording(); }, [rec.isRecording, rec.durationMillis]);
  useEffect(() => () => abort.current?.abort(), []);

  const examples = [
    t('ai.ex1', 'How much do I owe?'),
    t('ai.ex2', 'When is my rent due?'),
    t('ai.ex3', 'What are the house rules?'),
  ];

  async function ask(question: string) {
    if (!canAsk(question, busy)) return;
    setError(null);
    const q = question.trim();
    const sentPhoto = photo;
    const history = historyFor(turns);
    const userTurn: Turn = { id: `u${Date.now()}`, role: 'user', text: q, state: 'done', image: sentPhoto?.uri };
    const answerId = `a${Date.now()}`;
    setTurns(cur => [...cur, userTurn, { id: answerId, role: 'assistant', text: '', state: 'streaming' }]);
    setText(''); setPhoto(null); setBusy(true);
    const update = (patch: Partial<Turn>) => setTurns(cur => cur.map(x => (x.id === answerId ? { ...x, ...patch } : x)));
    abort.current = new AbortController();
    try {
      await askBahai(
        { question: q, history, image: sentPhoto ? { data: sentPhoto.data, mediaType: 'image/jpeg' } : null, lang },
        all => update({ text: all }),
        abort.current.signal,
      );
      update({ state: 'done' });
    } catch (e) {
      const code = e instanceof AskError ? e.message : 'network';
      update({ state: 'error', text: errorMessage(code, t) });
      if (code !== 'daily_limit' && code !== 'out_of_scope') { setText(q); if (sentPhoto) setPhoto(sentPhoto); } // let them retry
    } finally { setBusy(false); abort.current = null; }
  }

  async function pickPhoto(fromCamera: boolean) {
    setError(null);
    try {
      const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return setError(t('ai.photoPerm', 'BaHAI needs permission to use photos. You can allow it in Settings.'));
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
      const r = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      // Shrink before upload: readable for receipts, small enough for slow connections.
      const resize = (a.width ?? 0) > 1280 ? [{ resize: { width: 1280 } }] : [];
      const out = await manipulateAsync(a.uri, resize, { compress: 0.6, format: SaveFormat.JPEG, base64: true });
      if (!out.base64) throw new Error('no data');
      setPhoto({ uri: out.uri, data: out.base64 });
    } catch { setError(t('ai.photoFail', 'Could not open that photo. Try another one.')); }
  }

  async function startRecording() {
    setError(null);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) return setError(t('ai.micPerm', 'BaHAI needs the microphone to hear your question. You can allow it in Settings.'));
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch { setError(t('ai.micFail', 'Could not start recording. Try typing instead.')); }
  }

  async function stopRecording() {
    if (!recorder.isRecording) return;
    setVoiceBusy(true);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      if (!recorder.uri) throw new AskError('bad_audio');
      const { data, mediaType } = await fileToBase64(recorder.uri, 'audio/mp4');
      const words = await transcribeVoice(data, mediaType);
      if (!/\S/.test(words)) throw new AskError('transcribe_failed');
      setText(cur => (cur.trim() ? `${cur.trim()} ${words}` : words).slice(0, MAX_QUESTION));
    } catch (e) {
      setError(errorMessage(e instanceof AskError ? e.message : 'transcribe_failed', t));
    } finally { setVoiceBusy(false); }
  }

  const recording = rec.isRecording;
  const secs = Math.floor((rec.durationMillis ?? 0) / 1000);

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}>
          <Text style={s.link}>{t('auth.back', 'Back')}</Text>
        </Pressable>
        <Text style={s.title} numberOfLines={1}>{t('ai.title', 'Ask BaHAI')}</Text>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {turns.length === 0 && (
            <View style={s.intro}>
              <Text style={s.body}>{t('ai.intro', 'Ask about your rent, dues, receipts, amenities or house rules. You can type, speak, or send a photo of a receipt or bill.')}</Text>
              <Text style={s.muted}>{t('ai.privacy', 'BaHAI sees only your own records and cannot change any payment. BaHAI does not save photos or voice, but the AI provider may. See the privacy notice.')}</Text>
              {examples.map(q => (
                <Pressable key={q} accessibilityRole="button" style={s.chip} onPress={() => ask(q)} disabled={busy}>
                  <Text style={s.chipT}>{q}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {turns.map(x => (
            <View key={x.id} style={[s.bubble, x.role === 'user' ? s.mine : s.theirs, x.state === 'error' && s.errBubble]}>
              {x.image ? <Image source={{ uri: x.image }} style={s.thumb} accessibilityLabel={t('ai.photo', 'Photo')} /> : null}
              {x.state === 'streaming' && !x.text
                ? <ActivityIndicator color={colors.accent} />
                : <Text style={s.text} selectable>{x.role === 'assistant' ? plainText(x.text) : x.text}</Text>}
            </View>
          ))}
        </ScrollView>

        {error ? <Text style={s.error}>{error}</Text> : null}
        <View style={s.composer}>
          {photo ? (
            <View style={s.attach}>
              <Image source={{ uri: photo.uri }} style={s.thumbSmall} />
              <Text style={[s.muted, { flex: 1 }]}>{t('ai.photoReady', 'Photo added. Ask a question about it.')}</Text>
              <Pressable accessibilityRole="button" onPress={() => setPhoto(null)}>
                <Text style={s.link}>{t('chat.remove', 'Remove')}</Text>
              </Pressable>
            </View>
          ) : null}
          {recording || voiceBusy ? (
            <View style={s.attach}>
              <Text style={[s.body, { flex: 1 }]}>
                {voiceBusy ? t('ai.listening', 'Writing down what you said…') : `${t('ai.recording', 'Recording… tap Stop when done')} ${secs}s`}
              </Text>
              {recording ? (
                <Pressable accessibilityRole="button" style={s.stop} onPress={stopRecording}>
                  <Text style={s.sendT}>{t('ai.stop', 'Stop')}</Text>
                </Pressable>
              ) : <ActivityIndicator color={colors.accent} />}
            </View>
          ) : (
            <View style={s.tools}>
              <Pressable accessibilityRole="button" onPress={() => pickPhoto(true)} disabled={busy}>
                <Text style={s.link}>{t('ai.camera', 'Take photo')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => pickPhoto(false)} disabled={busy}>
                <Text style={s.link}>{t('ai.gallery', 'Choose photo')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={startRecording} disabled={busy}>
                <Text style={s.link}>{t('ai.speak', 'Speak')}</Text>
              </Pressable>
            </View>
          )}
          <View style={s.row}>
            <TextInput style={s.input} value={text} onChangeText={setText} multiline maxLength={MAX_QUESTION}
              placeholder={t('ai.placeholder', 'Type your question')} placeholderTextColor={colors.muted}
              autoCapitalize="sentences" accessibilityLabel={t('ai.placeholder', 'Type your question')} />
            <Pressable accessibilityRole="button" onPress={() => ask(text)} disabled={!canAsk(text, busy) || recording}
              style={[s.send, (!canAsk(text, busy) || recording) && { opacity: 0.5 }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.sendT}>{t('ai.ask', 'Ask')}</Text>}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.line },
  back: { minHeight: tap, justifyContent: 'center', paddingRight: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: colors.ink },
  list: { padding: 12, gap: 8, flexGrow: 1, justifyContent: 'flex-end' },
  intro: { gap: 10, paddingBottom: 8 },
  chip: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: colors.accent },
  chipT: { color: colors.accent, fontSize: 15, fontWeight: '500' },
  bubble: { maxWidth: '88%', borderRadius: radius, padding: 10, gap: 6 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.accentSoft },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface },
  errBubble: { backgroundColor: colors.warnSoft },
  thumb: { width: 180, height: 180, borderRadius: 8 },
  thumbSmall: { width: 44, height: 44, borderRadius: 6 },
  text: { fontSize: 16, color: colors.ink },
  composer: { padding: 8, gap: 8, borderTopWidth: 1, borderColor: colors.line },
  tools: { flexDirection: 'row', gap: 20, minHeight: 32, alignItems: 'center', paddingHorizontal: 4 },
  attach: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: tap, maxHeight: 120, borderWidth: 1, borderColor: colors.line, borderRadius: radius,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
  send: { minHeight: tap, paddingHorizontal: 16, borderRadius: radius, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  stop: { minHeight: tap, paddingHorizontal: 16, borderRadius: radius, backgroundColor: colors.warn, alignItems: 'center', justifyContent: 'center' },
  sendT: { color: '#fff', fontSize: 16, fontWeight: '600' },
  body: { fontSize: 15, color: colors.ink },
  muted: { fontSize: 14, color: colors.muted },
  link: { fontSize: 16, color: colors.accent, fontWeight: '600' },
  error: { color: colors.bad, paddingHorizontal: 12 },
});
