import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { Body, Button, ErrorText, Screen, Title } from '../components/ui';
import { Card, CardTitle, Chip, Muted, Row, SmallButton } from '../components/Card';

type Req = { id: string; status: 'pending' | 'granted' | 'denied'; reason: string; requested_at: string; expires_at: string | null;
  landlord_name: string; boarder_name: string; house_name: string; moved_out_on: string | null };

export default function AdminArchive() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [rows, setRows] = useState<Req[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_archive_requests');
    if (error) return setError(t('admin.loadFail', 'Could not load. Try again.'));
    setRows((data ?? []) as Req[]);
  }, [t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function decide(r: Req, grant: boolean) {
    setError(null); setBusy(r.id);
    const { error } = await supabase.rpc('admin_decide_archive', { p_request: r.id, p_grant: grant, p_days: 30 });
    setBusy(null);
    if (error) return setError(t('admin.saveFail', 'Could not save. Try again.'));
    load();
  }

  const label = (s: Req['status']) => s === 'pending' ? t('arch.pending', 'Waiting for admin')
    : s === 'granted' ? t('arch.granted', 'Access granted') : t('arch.denied', 'Denied');

  return (
    <Screen>
      <Title>{t('admin.archive', 'Archive access requests')}</Title>
      <Body>{t('admin.archiveNote', 'A grant lets the landlord read that one moved-out boarder\'s records for 30 days. They cannot change them.')}</Body>
      <ErrorText>{error}</ErrorText>
      {rows.length === 0 && <Body>{t('admin.noRequests', 'No requests yet.')}</Body>}
      {rows.map(r => (
        <Card key={r.id}>
          <CardTitle>{r.boarder_name} · {r.house_name}</CardTitle>
          <Muted>{t('admin.requestedBy', 'Requested by')} {r.landlord_name} · {new Date(r.requested_at).toLocaleDateString(locale)}</Muted>
          {r.moved_out_on ? <Muted>{t('home.movedOut', 'Moved out')}: {new Date(r.moved_out_on).toLocaleDateString(locale)}</Muted> : null}
          <Body>“{r.reason}”</Body>
          <Chip label={label(r.status)} tone={r.status === 'pending' ? 'warn' : r.status === 'granted' ? 'ok' : 'bad'} />
          {r.status === 'granted' && r.expires_at
            ? <Muted>{t('arch.until', 'Until')} {new Date(r.expires_at).toLocaleDateString(locale)}</Muted> : null}
          {r.status === 'pending' && (
            <Row>
              <SmallButton title={t('admin.grant', 'Grant 30 days')} disabled={busy === r.id} onPress={() => decide(r, true)} />
              <SmallButton tone="bad" title={t('admin.deny', 'Deny')} disabled={busy === r.id} onPress={() => decide(r, false)} />
            </Row>
          )}
        </Card>
      ))}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
