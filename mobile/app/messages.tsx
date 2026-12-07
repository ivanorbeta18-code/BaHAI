import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { myChats } from '../src/lib/chat-api';
import type { ChatRow } from '../src/lib/chat';
import { colors, radius, tap } from '../src/theme';
import { Body, Button, Screen, Title } from '../components/ui';

// Landlord: the private chats of one boarding house, current boarders first, then moved-out (read only).
export default function Messages() {
  const { house, name } = useLocalSearchParams<{ house: string; name?: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const [rows, setRows] = useState<ChatRow[] | null>(null);

  useFocusEffect(useCallback(() => {
    myChats()
      .then(r => setRows(r.filter(c => c.house_id === house && c.membership_id)))
      .catch(() => setRows([]));
  }, [house]));

  const open = (c: ChatRow) => router.push({ pathname: '/chat', params: {
    house: c.house_id, membership: c.membership_id!, title: c.title, ...(c.read_only ? { readOnly: '1' } : {}) } });

  const row = (c: ChatRow) => (
    <Pressable key={c.membership_id} accessibilityRole="button" style={s.card} onPress={() => open(c)}>
      <View style={s.top}>
        <Text style={s.name}>{c.title}</Text>
        {c.unread > 0 ? <Text style={s.badge}>{c.unread}</Text> : null}
      </View>
      <Text style={s.last} numberOfLines={1}>{c.last_body ?? t('chat.none', 'No messages yet.')}</Text>
    </Pressable>
  );

  const active = (rows ?? []).filter(c => !c.read_only);
  const moved = (rows ?? []).filter(c => c.read_only);

  return (
    <Screen>
      <Title>{t('chat.messages', 'Messages')}</Title>
      {name ? <Body>{name}</Body> : null}
      {rows && rows.length === 0 ? <Body>{t('home.noBoarders', 'No boarders yet. Create an invite code.')}</Body> : null}
      {active.map(row)}
      {moved.length > 0 ? <Text style={s.h}>{t('chat.movedOut', 'Moved out (read only)')}</Text> : null}
      {moved.map(row)}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  card: { minHeight: tap, backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 4 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 17, fontWeight: '700', color: colors.ink },
  last: { fontSize: 14, color: colors.muted },
  badge: { minWidth: 24, textAlign: 'center', fontSize: 13, fontWeight: '700', color: '#fff', backgroundColor: colors.accent,
    borderRadius: 12, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  h: { fontSize: 15, fontWeight: '700', color: colors.muted, marginTop: 8 },
});
