import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { Card, CardTitle, Chip, Muted, Row, SmallButton } from '../components/Card';

type U = { id: string; email: string; name: string; role: 'admin' | 'landlord' | 'boarder'; wants_landlord: boolean; created_at: string };

export default function AdminUsers() {
  const { t } = useTranslation();
  const router = useRouter();
  const [users, setUsers] = useState<U[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inactive, setInactive] = useState<Set<string>>(new Set()); // deleted accounts (migration 025)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_users');
    if (error) return setError(t('admin.loadFail', 'Could not load. Try again.'));
    setUsers((data ?? []) as U[]);
    // Loaded on its own so an older database without the column changes nothing.
    const a = await supabase.from('profiles').select('id, active').eq('active', false);
    setInactive(new Set(a.error ? [] : ((a.data ?? []) as { id: string }[]).map(x => x.id)));
  }, [t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function setRole(u: U, role: 'landlord' | 'boarder') {
    setError(null); setBusy(u.id);
    const { error } = await supabase.rpc('admin_set_role', { p_user: u.id, p_role: role });
    setBusy(null);
    if (error) {
      if (error.message.includes('landlord_has_houses'))
        return setError(t('admin.hasHouses', 'This landlord still owns a boarding house. Move the house first.'));
      return setError(t('admin.saveFail', 'Could not save. Try again.'));
    }
    load();
  }

  const term = q.trim().toLowerCase();
  const shown = term ? users.filter(u => u.email.toLowerCase().includes(term) || u.name.toLowerCase().includes(term)) : users;
  const roleLabel = (r: U['role']) => r === 'admin' ? t('role.admin', 'Admin') : r === 'landlord' ? t('role.landlord', 'Landlord') : t('role.boarder', 'Boarder');

  return (
    <Screen>
      <Title>{t('admin.users', 'Users and roles')}</Title>
      <Body>{t('admin.usersNote', 'Make a user a landlord, then create their boarding house.')}</Body>
      <Field label={t('admin.search', 'Search name or email')} value={q} onChangeText={setQ} />
      <ErrorText>{error}</ErrorText>
      {shown.map(u => (
        <Card key={u.id}>
          <CardTitle>{u.name}</CardTitle>
          <Muted>{u.email}</Muted>
          <Row>
            <Chip label={roleLabel(u.role)} tone={u.role === 'admin' ? 'plain' : 'ok'} />
            {inactive.has(u.id) && <Chip label={t('admin.deleted', 'Deleted account')} tone="bad" />}
            {u.wants_landlord && u.role === 'boarder' && <Chip label={t('admin.wantsLandlord', 'Asked to be a landlord')} tone="warn" />}
          </Row>
          {!inactive.has(u.id) && u.role === 'boarder' && (
            <SmallButton title={t('admin.makeLandlord', 'Make landlord')} disabled={busy === u.id} onPress={() => setRole(u, 'landlord')} />
          )}
          {!inactive.has(u.id) && u.role === 'landlord' && (
            <Row>
              <SmallButton title={t('admin.newHouse', 'Create boarding house')} onPress={() => router.push({ pathname: '/admin-houses', params: { landlord: u.id } })} />
              <SmallButton tone="bad" title={t('admin.makeBoarder', 'Make boarder')} disabled={busy === u.id} onPress={() => setRole(u, 'boarder')} />
            </Row>
          )}
        </Card>
      ))}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
