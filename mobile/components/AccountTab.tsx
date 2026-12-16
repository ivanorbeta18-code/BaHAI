import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { confirmAsync, notice } from '../src/lib/confirm';
import { cleanName, deleteRefusal } from '../src/lib/tabs';
import { colors, radius, tap, peso } from '../src/theme';
import { LanguageToggle } from './LanguageToggle';

// Account tab (Feature 007), the same for every role: name, language, privacy notice, log out and
// delete account. Deleting sets the account to inactive in the database (migration 025); records stay.
export function AccountTab({ role, owedCentavos = 0, onNameChanged }:
  { role: string | null; owedCentavos?: number; onNameChanged?: (name: string) => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<'name' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    setEmail(data.user.email ?? '');
    const p = await supabase.from('profiles').select('name').eq('id', data.user.id).single();
    if (p.data) { setName(p.data.name); setDraft(p.data.name); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const roleLabel = role === 'admin' ? t('role.admin', 'Admin') : role === 'landlord' ? t('role.landlord', 'Landlord') : t('role.boarder', 'Boarder');

  async function saveName() {
    setError(null); setSaved(false);
    const v = cleanName(draft);
    if (!v) return setError(t('account.nameRule', 'Enter a name of 2 to 60 characters.'));
    if (v === name) { setEditing(false); return; }
    setBusy('name');
    const { data } = await supabase.auth.getUser();
    const { error } = data.user
      ? await supabase.from('profiles').update({ name: v }).eq('id', data.user.id)
      : { error: new Error('signed out') };
    setBusy(null);
    if (error) return setError(t('amen.saveFail', 'Could not save. Try again.'));
    setName(v); setDraft(v); setEditing(false); setSaved(true);
    onNameChanged?.(v);
  }

  async function deleteAccount() {
    setError(null);
    const what = role === 'boarder'
      ? t('account.deleteBoarder', 'You will be moved out of your boarding houses and logged out on every phone. Your landlord keeps your payment records.')
      : role === 'landlord'
        ? t('account.deleteLandlord', 'You will be logged out on every phone. Your boarding houses and their records are kept.')
        : t('account.deleteAdmin', 'You will be logged out on every phone.');
    const owes = owedCentavos > 0 ? '\n\n' + t('account.deleteOwes', 'You still owe {{amt}}.', { amt: peso(owedCentavos) }) : '';
    const ok = await confirmAsync(
      t('account.deleteTitle', 'Delete your account?'),
      what + owes + '\n\n' + t('account.deleteFinal', "You won't be able to log in with this account again."),
      t('account.delete', 'Delete account'), t('cancel', 'Cancel'));
    if (!ok) return;
    setBusy('delete');
    const { error } = await supabase.rpc('deactivate_my_account');
    setBusy(null);
    if (error) {
      const why = deleteRefusal(error.message);
      if (why === 'last_admin') return setError(t('account.lastAdmin', 'You are the only admin, so this account cannot be deleted.'));
      if (why === 'landlord_has_boarders')
        return setError(t('account.hasBoarders', 'Move out the boarders of your boarding houses first, then delete your account.'));
      if (why !== 'already_inactive') return setError(t('amen.saveFail', 'Could not save. Try again.'));
    }
    // The database already ended every session; this clears the one on this phone or browser.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    notice(t('account.deleted', 'Your account was deleted.'));
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={s.profile}>
        <View style={s.avatar}><Text style={s.avatarT}>{(name || email).slice(0, 1).toUpperCase()}</Text></View>
        <View style={{ flexShrink: 1 }}>
          <Text style={s.name}>{name || '—'}</Text>
          <Text style={s.muted}>{email}</Text>
          <Text style={s.role}>{roleLabel}</Text>
        </View>
      </View>

      <Text style={s.h}>{t('account.settings', 'Account settings')}</Text>
      <View style={s.group}>
        {editing ? (
          <View style={s.edit}>
            <Text style={s.label}>{t('account.name', 'Name')}</Text>
            <TextInput value={draft} onChangeText={setDraft} autoCapitalize="words" autoFocus maxLength={60}
              accessibilityLabel={t('account.name', 'Name')} style={s.input} onSubmitEditing={saveName} />
            <View style={s.row}>
              <Pressable accessibilityRole="button" style={s.small} onPress={() => { setEditing(false); setDraft(name); setError(null); }}>
                <Text style={s.link}>{t('cancel', 'Cancel')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[s.small, s.smallOn]} disabled={busy === 'name'} onPress={saveName}>
                {busy === 'name' ? <ActivityIndicator color="#fff" /> : <Text style={s.smallOnT}>{t('account.save', 'Save')}</Text>}
              </Pressable>
            </View>
          </View>
        ) : (
          <Item label={t('account.changeName', 'Change name')} value={saved ? t('account.saved', 'Saved') : undefined}
            onPress={() => { setEditing(true); setSaved(false); }} />
        )}
        <View style={[s.item, s.itemLine]}>
          <Text style={s.itemT}>{t('account.language', 'Language')}</Text>
          <LanguageToggle />
        </View>
        <Item label={t('privacy.title', 'Privacy notice')} onPress={() => router.push('/privacy')} last />
      </View>

      {error ? <Text style={s.error}>{error}</Text> : null}

      <View style={s.group}>
        <Item label={t('logout', 'Log out')} onPress={() => supabase.auth.signOut()} />
        <Item label={t('account.delete', 'Delete account')} danger onPress={deleteAccount} busy={busy === 'delete'} last />
      </View>
    </View>
  );
}

function Item({ label, value, onPress, danger, busy, last }:
  { label: string; value?: string; onPress: () => void; danger?: boolean; busy?: boolean; last?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={busy}
      style={({ pressed }) => [s.item, !last && s.itemLine, pressed && { opacity: 0.6 }]}>
      <Text style={[s.itemT, danger && { color: colors.bad }]}>{label}</Text>
      {busy ? <ActivityIndicator color={colors.bad} /> : <Text style={s.muted}>{value ?? '›'}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surface, borderRadius: radius, padding: 16 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  avatarT: { color: '#fff', fontSize: 24, fontWeight: '700' },
  name: { fontSize: 18, fontWeight: '700', color: colors.ink },
  role: { marginTop: 4, alignSelf: 'flex-start', fontSize: 12, fontWeight: '600', color: colors.accent, backgroundColor: colors.accentSoft,
    paddingHorizontal: 10, paddingVertical: 2, borderRadius: 99, overflow: 'hidden' },
  h: { fontSize: 15, fontWeight: '700', color: colors.muted, marginTop: 4 },
  group: { backgroundColor: colors.surface, borderRadius: radius, paddingHorizontal: 16 },
  item: { minHeight: tap + 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  itemLine: { borderBottomWidth: 1, borderColor: colors.line },
  itemT: { fontSize: 16, color: colors.ink },
  edit: { paddingVertical: 12, gap: 8, borderBottomWidth: 1, borderColor: colors.line },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  input: { height: 48, borderRadius: radius, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, fontSize: 16,
    color: colors.ink, backgroundColor: colors.paper },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  small: { minHeight: 40, minWidth: 80, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  smallOn: { backgroundColor: colors.accent },
  smallOnT: { color: '#fff', fontSize: 15, fontWeight: '600' },
  link: { fontSize: 15, fontWeight: '600', color: colors.accent },
  muted: { fontSize: 13, color: colors.muted },
  error: { fontSize: 14, color: colors.bad },
});
