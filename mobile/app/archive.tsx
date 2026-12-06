import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { peso } from '../src/theme';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { Card, CardTitle, Chip, Muted, SmallButton } from '../components/Card';

type Past = { membership_id: string; house_name: string; boarder_name: string; moved_out_on: string | null;
  request_status: 'pending' | 'granted' | 'denied' | null; expires_at: string | null };
type Pay = { id: string; amount_centavos: number; paid_at: string; status: string };

// Landlord: moved-out boarders. Records stay hidden until the admin grants access (read-only, time-limited).
export default function Archive() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [rows, setRows] = useState<Past[]>([]);
  const [open, setOpen] = useState<string | null>(null);   // membership being requested
  const [reason, setReason] = useState('');
  const [pays, setPays] = useState<Record<string, Pay[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_archived_boarders');
    if (error) return setError(t('admin.loadFail', 'Could not load. Try again.'));
    const list = (data ?? []) as Past[];
    setRows(list);
    const granted = list.filter(r => r.request_status === 'granted' && r.expires_at && new Date(r.expires_at) > new Date());
    const map: Record<string, Pay[]> = {};
    for (const g of granted) { // RLS returns these only while the grant is live.
      const p = await supabase.from('payments').select('id, amount_centavos, paid_at, status')
        .eq('membership_id', g.membership_id).order('paid_at', { ascending: false });
      map[g.membership_id] = (p.data ?? []) as Pay[];
    }
    setPays(map);
  }, [t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onRequest(id: string) {
    setError(null);
    if (reason.trim().length < 3) return setError(t('arch.reasonReq', 'Write a short reason for the admin.'));
    setLoading(true);
    const { error } = await supabase.rpc('request_archive_access', { p_membership: id, p_reason: reason.trim() });
    setLoading(false);
    if (error) {
      if (error.message.includes('already_pending')) return setError(t('arch.already', 'You already asked. Wait for the admin.'));
      return setError(t('admin.saveFail', 'Could not save. Try again.'));
    }
    setOpen(null); setReason(''); load();
  }

  function status(r: Past) {
    const live = r.request_status === 'granted' && r.expires_at && new Date(r.expires_at) > new Date();
    if (live) return <Chip label={`${t('arch.granted', 'Access granted')} · ${t('arch.until', 'Until')} ${new Date(r.expires_at!).toLocaleDateString(locale)}`} />;
    if (r.request_status === 'pending') return <Chip tone="warn" label={t('arch.pending', 'Waiting for admin')} />;
    if (r.request_status === 'denied') return <Chip tone="bad" label={t('arch.denied', 'Denied')} />;
    if (r.request_status === 'granted') return <Chip tone="plain" label={t('arch.expired', 'Access expired')} />;
    return <Chip tone="plain" label={t('arch.hidden', 'Records hidden')} />;
  }

  return (
    <Screen>
      <Title>{t('arch.title', 'Past boarders')}</Title>
      <Body>{t('arch.note', 'Records of boarders who moved out are archived. Ask the admin if you need to see them.')}</Body>
      <ErrorText>{error}</ErrorText>
      {rows.length === 0 && <Body>{t('arch.none', 'No past boarders.')}</Body>}
      {rows.map(r => {
        const canAsk = r.request_status !== 'pending' && !pays[r.membership_id];
        return (
          <Card key={r.membership_id}>
            <CardTitle>{r.boarder_name}</CardTitle>
            <Muted>{r.house_name}{r.moved_out_on ? ` · ${t('home.movedOut', 'Moved out')} ${new Date(r.moved_out_on).toLocaleDateString(locale)}` : ''}</Muted>
            {status(r)}
            {(pays[r.membership_id] ?? []).map(p => (
              <SmallButton key={p.id} title={`${new Date(p.paid_at).toLocaleDateString(locale)} · ${peso(p.amount_centavos)}`}
                onPress={() => router.push({ pathname: '/receipt', params: { id: p.id } })} />
            ))}
            {canAsk && open !== r.membership_id && (
              <SmallButton title={t('arch.ask', 'Request access')} onPress={() => { setOpen(r.membership_id); setReason(''); }} />
            )}
            {open === r.membership_id && (
              <>
                <Field label={t('arch.reason', 'Why do you need these records?')} value={reason} onChangeText={setReason}
                  autoCapitalize="sentences" multiline maxLength={500} />
                <Button title={t('arch.send', 'Send request')} onPress={() => onRequest(r.membership_id)} loading={loading} />
              </>
            )}
          </Card>
        );
      })}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
