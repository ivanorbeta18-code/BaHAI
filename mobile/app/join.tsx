import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

export default function Join() {
  const { t } = useTranslation();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onJoin() {
    setError(null);
    if (!code.trim()) return setError(t('join.enter', 'Enter the invite code.'));
    setLoading(true);
    const { error } = await supabase.rpc('redeem_invite', { p_code: code.trim() });
    setLoading(false);
    if (error) {
      if (error.message?.includes('code_full')) return setError(t('join.full', 'This test code has reached its limit of joins.'));
      if (error.message?.includes('has_real_house') || error.message?.includes('boarders_only'))
        return setError(t('join.newOnly', 'This test code is only for new accounts. Sign up with another email to try it.'));
      if (error.message?.includes('already_has_sample_house'))
        return setError(t('join.hasSample', 'You already have a sample boarding house. It is on your home screen.'));
      if (error.message?.includes('already_member')) return setError(t('join.already', 'You are already in this boarding house.'));
      return setError(t('join.bad', 'That code is wrong, used, or expired.'));
    }
    router.replace('/');
  }

  return (
    <Screen>
      <Title>{t('join.title', 'Join a boarding house')}</Title>
      <Body>{t('join.body', 'Ask your landlord for an invite code.')}</Body>
      <Field label={t('join.code', 'Invite code')} value={code} onChangeText={setCode} autoCapitalize="none" />
      <ErrorText>{error}</ErrorText>
      <Button title={t('join.submit', 'Join')} onPress={onJoin} loading={loading} />
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}