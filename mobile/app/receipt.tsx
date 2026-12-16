import { useCallback, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { colors, radius, tap, peso } from '../src/theme';

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [pay, setPay] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [amends, setAmends] = useState<any[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reload on focus so a correction made on the next screen shows immediately.
  useFocusEffect(useCallback(() => { (async () => {
    const { data: u } = await supabase.auth.getUser();
    if (u.user) setRole((await supabase.from('profiles').select('role').eq('id', u.user.id).single()).data?.role ?? null);
    setPay((await supabase.from('payments').select('*, memberships(status, house_id, boarding_houses(name), profiles!boarder_id(name))').eq('id', id).single()).data);
    setItems((await supabase.from('receipt_items').select('*').eq('payment_id', id)).data ?? []);
    setAmends((await supabase.from('payment_amendments').select('*').eq('payment_id', id)
      .order('changed_at', { ascending: false })).data ?? []);
  })(); }, [id]));

  const confirm = async () => {
    setErr(null); setBusy(true);
    const { error } = await supabase.rpc('confirm_payment', { p_id: id });
    setBusy(false);
    if (error) return setErr(error.message);
    setPay({ ...pay, status: 'confirmed' });
  };

  if (!pay) return <View style={s.screen} />;
  const latest = amends[0];
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top', 'left', 'right']}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={s.screen}>
      <Pressable accessibilityRole="button" style={s.link} onPress={() => router.back()}>
        <Text style={s.linkT}>‹ {t('auth.back', 'Back')}</Text>
      </Pressable>
      {latest && (
        <View style={s.alert}>
          <Text style={s.bold}>{t('changed')}</Text>
          <Text>{t('before')}: {peso(latest.old_amount_centavos)}   {t('now')}: {peso(latest.new_amount_centavos)}</Text>
          {role === 'boarder' && (
            <Text style={s.muted}>{t('receipt.wrong', 'If this looks wrong, ask your landlord before confirming.')}</Text>
          )}
        </View>
      )}

      {/* Which boarding house this receipt belongs to (Feature 005); admin and landlord also see the boarder. */}
      <View style={{ gap: 2 }}>
        <Text style={s.bold}>{pay.memberships?.boarding_houses?.name ?? '—'}</Text>
        <Text style={s.muted}>{role !== 'boarder' ? `${pay.memberships?.profiles?.name ?? '—'} · ` : ''}{new Date(pay.paid_at).toLocaleDateString(locale)}</Text>
      </View>
      <Text style={s.big}>{peso(pay.amount_centavos)}</Text>
      <View style={s.card}>
        {items.map(i => (
          <View key={i.id} style={s.li}><Text>{i.label}</Text><Text>{peso(i.amount_centavos)}</Text></View>
        ))}
        <View style={s.li}>
          <Text style={s.bold}>{t('total')}</Text>
          <Text style={s.bold}>{peso(items.reduce((a, i) => a + i.amount_centavos, 0))}</Text>
        </View>
      </View>

      {role === 'boarder' && pay.status === 'pending' && (
        <>
          <Pressable accessibilityRole="button" style={[s.btn, busy && { opacity: 0.7 }]} onPress={confirm} disabled={busy}>
            <Text style={s.btnT}>{latest ? t('looksRight') : t('confirm')}</Text>
          </Pressable>
          {err ? <Text style={s.error}>{err}</Text> : null}
          <Text style={s.muted}>{t('autoConfirm')}</Text>
        </>
      )}
      {role === 'admin' && (
        <Text style={s.muted}>
          {pay.status === 'confirmed' ? t('receipt.confirmed', 'Confirmed by the boarder.') : t('receipt.waiting', 'Waiting for the boarder to confirm.')}
        </Text>
      )}
      {role === 'landlord' && pay.memberships?.status !== 'archived' && (
        <>
          <Text style={s.muted}>
            {pay.status === 'confirmed' ? t('receipt.confirmed', 'Confirmed by the boarder.') : t('receipt.waiting', 'Waiting for the boarder to confirm.')}
          </Text>
          <Pressable accessibilityRole="button" style={s.btn}
            onPress={() => router.push({ pathname: '/amend', params: { id } })}>
            <Text style={s.btnT}>{t('amend.title', 'Correct this payment')}</Text>
          </Pressable>
        </>
      )}

      {pay.memberships?.house_id ? (
        <Pressable accessibilityRole="button" style={s.link}
          onPress={() => router.push({ pathname: '/chat', params: {
            house: pay.memberships.house_id, membership: pay.membership_id, payment: id,
            ...(pay.memberships.status === 'archived' ? { readOnly: '1' } : {}) } })}>
          <Text style={s.linkT}>{role === 'landlord'
            ? t('chat.askBoarder', 'Message the boarder about this')
            : t('chat.question', 'Question this amount')}</Text>
        </Pressable>
      ) : null}

      {amends.length > 0 && (
        <View style={s.card}>
          <Text style={s.bold}>{t('receipt.history', 'Correction history')}</Text>
          {amends.map(a => (
            <View key={a.id} style={s.li}>
              <Text style={s.muted}>{new Date(a.changed_at).toLocaleString(locale)}</Text>
              <Text>{peso(a.old_amount_centavos)} → {peso(a.new_amount_centavos)}</Text>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { padding: 16, paddingBottom: 40, gap: 12 },
  big: { fontSize: 30, fontWeight: '700', color: colors.ink },
  card: { backgroundColor: colors.surface, borderRadius: radius, padding: 14 },
  li: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  bold: { fontWeight: '700', color: colors.ink }, muted: { fontSize: 13, color: colors.muted },
  alert: { backgroundColor: colors.badSoft, borderRadius: radius, padding: 14, gap: 4 },
  btn: { minHeight: tap, borderRadius: radius, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  error: { fontSize: 14, color: '#B3392F' },
  btnT: { color: '#fff', fontSize: 16, fontWeight: '500' },
  link: { minHeight: tap, justifyContent: 'center' },
  linkT: { fontSize: 15, fontWeight: '500', color: colors.accent },
});