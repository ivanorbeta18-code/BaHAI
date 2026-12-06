import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { canSendBody, isReadOnlyError, MAX_BODY, mergeMessages, type ChatRef, type Msg } from '../src/lib/chat';
import { loadMessages, markRead, sendMessage, subscribeToChat } from '../src/lib/chat-api';
import { notifyMessage } from '../src/lib/notify';
import { colors, peso, radius, tap } from '../src/theme';

const PAGE = 50;

// One screen for both chats: the house chat (no membership) and a boarder's private chat with the landlord.
export default function Chat() {
  const { house, membership, payment, title, readOnly } = useLocalSearchParams<{
    house: string; membership?: string; payment?: string; title?: string; readOnly?: string;
  }>();
  const ref: ChatRef = useMemo(() => ({ houseId: house, membershipId: membership || null }), [house, membership]);
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [attach, setAttach] = useState<{ id: string; amount: number; paidAt: string } | null>(null);
  const [closed, setClosed] = useState(readOnly === '1');
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const stickToEnd = useRef(true);

  // "Question this amount" passes a payment: show its card above the box until it is sent.
  useEffect(() => {
    if (!payment) return;
    supabase.from('payments').select('id, amount_centavos, paid_at').eq('id', payment).single()
      .then(({ data }) => { if (data) setAttach({ id: data.id, amount: data.amount_centavos, paidAt: data.paid_at }); });
  }, [payment]);

  useFocusEffect(useCallback(() => {
    let live = true;
    supabase.auth.getUser().then(({ data }) => { if (live) setMe(data.user?.id ?? null); });
    setLoading(true);
    loadMessages(ref, undefined, PAGE)
      .then(list => {
        if (!live) return;
        stickToEnd.current = true;
        setMsgs(list); setHasMore(list.length === PAGE); setError(null);
        markRead(ref);
      })
      .catch(() => { if (live) setError(t('chat.loadFail', 'Could not load messages. Check your connection.')); })
      .finally(() => { if (live) setLoading(false); });
    const stop = subscribeToChat(ref, m => {
      stickToEnd.current = true;
      setMsgs(cur => mergeMessages(cur, [m]));
      markRead(ref);
    }, () => {
      // (Re)joined the live feed, e.g. after the phone slept: fetch anything sent while we were away.
      loadMessages(ref, undefined, PAGE)
        .then(latest => { if (!live) return; stickToEnd.current = true; setMsgs(cur => mergeMessages(cur, latest)); markRead(ref); })
        .catch(() => {});
    });
    return () => { live = false; stop(); };
  }, [ref, t]));

  async function loadEarlier() {
    if (!msgs.length) return;
    try {
      const older = await loadMessages(ref, msgs[0].created_at, PAGE);
      stickToEnd.current = false;
      setMsgs(cur => mergeMessages(older, cur));
      setHasMore(older.length === PAGE);
    } catch { setError(t('chat.loadFail', 'Could not load messages. Check your connection.')); }
  }

  async function onSend() {
    if (!canSendBody(text) || sending) return;
    setSending(true); setError(null);
    try {
      const m = await sendMessage(ref, text, attach?.id);
      stickToEnd.current = true;
      setMsgs(cur => mergeMessages(cur, [m]));
      setText(''); setAttach(null);
      notifyMessage(m.id);
    } catch (e: any) {
      if (isReadOnlyError(e?.message ?? '')) setClosed(true);
      else setError(t('chat.sendFail', 'Could not send. Check your connection and try again.'));
    } finally { setSending(false); }
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const time = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fallbackTitle = ref.membershipId ? t('chat.private', 'Private chat') : t('chat.house', 'House chat');

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}>
          <Text style={s.link}>{t('auth.back', 'Back')}</Text>
        </Pressable>
        <Text style={s.title} numberOfLines={1}>{title || fallbackTitle}</Text>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => { if (stickToEnd.current) scroll.current?.scrollToEnd({ animated: false }); }}>
          {hasMore && (
            <Pressable accessibilityRole="button" onPress={loadEarlier} style={s.more}>
              <Text style={s.link}>{t('chat.earlier', 'Load earlier messages')}</Text>
            </Pressable>
          )}
          {loading && !msgs.length ? <ActivityIndicator color={colors.accent} /> : null}
          {!loading && !msgs.length ? (
            <Text style={s.muted}>{ref.membershipId
              ? t('chat.emptyPrivate', 'No messages yet. Only you and the other person can see this chat.')
              : t('chat.emptyHouse', 'No messages yet. Everyone living in this boarding house can see this chat.')}</Text>
          ) : null}
          {msgs.map(m => {
            const mine = m.author_id === me;
            return (
              <View key={m.id} style={[s.bubble, mine ? s.mine : s.theirs]}>
                <Text style={s.who}>{mine ? t('notes.you', 'You') : (m.author_name ?? '—')} · {time(m.created_at)}</Text>
                {m.payment_id && m.payment_amount_centavos != null && m.payment_paid_at ? (
                  <Pressable accessibilityRole="button" style={s.card}
                    onPress={() => router.push({ pathname: '/receipt', params: { id: m.payment_id! } })}>
                    <Text style={s.cardT}>{t('chat.about', 'About: receipt')} {date(m.payment_paid_at)} · {peso(m.payment_amount_centavos)}</Text>
                  </Pressable>
                ) : null}
                <Text style={s.text}>{m.body}</Text>
              </View>
            );
          })}
        </ScrollView>

        {error ? <Text style={s.error}>{error}</Text> : null}
        {closed ? (
          <View style={s.banner}>
            <Text style={s.body}>{t('chat.readOnly', 'Read only after move-out. You can still read the messages.')}</Text>
          </View>
        ) : (
          <View style={s.composer}>
            {attach ? (
              <View style={[s.card, s.attach]}>
                <Text style={[s.cardT, { flex: 1 }]}>{t('chat.about', 'About: receipt')} {date(attach.paidAt)} · {peso(attach.amount)}</Text>
                <Pressable accessibilityRole="button" onPress={() => setAttach(null)}>
                  <Text style={s.link}>{t('chat.remove', 'Remove')}</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={s.row}>
              <TextInput style={s.input} value={text} onChangeText={setText} multiline maxLength={MAX_BODY}
                placeholder={t('chat.placeholder', 'Write a message')} placeholderTextColor={colors.muted}
                autoCapitalize="sentences" accessibilityLabel={t('chat.placeholder', 'Write a message')} />
              <Pressable accessibilityRole="button" onPress={onSend} disabled={!canSendBody(text) || sending}
                style={[s.send, (!canSendBody(text) || sending) && { opacity: 0.5 }]}>
                {sending ? <ActivityIndicator color="#fff" /> : <Text style={s.sendT}>{t('notes.send', 'Send')}</Text>}
              </Pressable>
            </View>
          </View>
        )}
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
  more: { alignItems: 'center', minHeight: tap, justifyContent: 'center' },
  bubble: { maxWidth: '85%', borderRadius: radius, padding: 10, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.accentSoft },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface },
  who: { fontSize: 12, color: colors.muted },
  text: { fontSize: 16, color: colors.ink },
  card: { borderWidth: 1, borderColor: colors.accent, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
  cardT: { fontSize: 13, color: colors.accent, fontWeight: '600' },
  attach: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  composer: { padding: 8, gap: 8, borderTopWidth: 1, borderColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: tap, maxHeight: 120, borderWidth: 1, borderColor: colors.line, borderRadius: radius,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
  send: { minHeight: tap, paddingHorizontal: 16, borderRadius: radius, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  sendT: { color: '#fff', fontSize: 16, fontWeight: '600' },
  banner: { margin: 8, padding: 12, borderRadius: radius, backgroundColor: colors.warnSoft },
  body: { fontSize: 15, color: colors.ink },
  muted: { fontSize: 15, color: colors.muted, textAlign: 'center' },
  link: { fontSize: 16, color: colors.accent, fontWeight: '600' },
  error: { color: colors.bad, paddingHorizontal: 12 },
});
