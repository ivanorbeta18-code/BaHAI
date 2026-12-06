import { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { colors, radius } from '../src/theme';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

type Note = { id: string; author_id: string; body: string; created_at: string };

export default function Notes() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [notes, setNotes] = useState<Note[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [role, setRole] = useState<string>('boarder');
  const [canWrite, setCanWrite] = useState(true);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  const load = useCallback(async () => {
    const u = await supabase.auth.getUser();
    const uid = u.data.user?.id ?? null;
    setMe(uid);
    if (uid) {
      const r = await supabase.from('profiles').select('role').eq('id', uid).single();
      setRole(r.data?.role ?? 'boarder');
    }
    const pm = await supabase.from('payments').select('memberships(status, boarder_id)').eq('id', id).single();
    const mem = (pm.data as any)?.memberships as { status: string; boarder_id: string } | null;
    setCanWrite(!mem || mem.boarder_id === uid || mem.status === 'active');
    const n = await supabase.from('payment_notes').select('id, author_id, body, created_at')
      .eq('payment_id', id).order('created_at', { ascending: true });
    setNotes((n.data ?? []) as Note[]);
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onSend() {
    setError(null);
    const body = text.trim();
    if (!body) return setError(t('notes.empty', 'Write your message first.'));
    setLoading(true);
    const { error } = await supabase.from('payment_notes').insert({ payment_id: id, body });
    setLoading(false);
    if (error) return setError(t('notes.fail', 'Could not send. Try again.'));
    setText('');
    load();
  }

  const other = role === 'landlord' ? t('notes.boarder', 'Boarder') : t('notes.landlord', 'Landlord');

  return (
    <Screen>
      <Title>{t('notes.title', 'Questions about this payment')}</Title>
      {notes.length === 0 && (
        <Body>{t('notes.none', 'No messages yet. If the amount looks wrong, write to your landlord here.')}</Body>
      )}
      {notes.map(n => (
        <View key={n.id} style={[s.bubble, n.author_id === me && s.mine]}>
          <Text style={s.who}>
            {n.author_id === me ? t('notes.you', 'You') : other} · {new Date(n.created_at).toLocaleString(locale)}
          </Text>
          <Text style={s.text}>{n.body}</Text>
        </View>
      ))}
      {canWrite ? (
        <>
          <Field label={t('notes.write', 'Your message')} value={text} onChangeText={setText}
            autoCapitalize="sentences" multiline maxLength={500} />
          <ErrorText>{error}</ErrorText>
          <Button title={t('notes.send', 'Send')} onPress={onSend} loading={loading} />
        </>
      ) : (
        <Body>{t('notes.readOnly', 'This boarder has moved out, so these messages are read-only.')}</Body>
      )}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  bubble: { backgroundColor: colors.surface, borderRadius: radius, padding: 12, gap: 4 },
  mine: { backgroundColor: colors.accentSoft },
  who: { fontSize: 12, color: colors.muted },
  text: { fontSize: 16, color: colors.ink },
});