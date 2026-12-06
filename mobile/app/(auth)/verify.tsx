import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../../components/ui';
import { LanguageToggle } from '../../components/LanguageToggle';

export default function Verify() {
  const { t } = useTranslation();
  const router = useRouter();
  const { email = '' } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onVerify() {
    setError(null); setInfo(null);
    if (code.trim().length !== 6) return setError(t('auth.codeLen', 'Enter the 6-digit code.'));
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'email' });
    setLoading(false);
    if (error) setError(t('auth.codeBad', 'That code is wrong or expired.'));
    // On success a session starts and the root layout redirects to home.
  }

  async function onResend() {
    setError(null); setInfo(null);
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    if (error) setError(error.message);
    else setInfo(t('auth.resent', 'A new code was sent.'));
  }

  return (
    <Screen>
      <LanguageToggle />
      <Title>{t('auth.verifyTitle', 'Enter your code')}</Title>
      <Body>{t('auth.verifyBody', 'We sent a 6-digit code to {{email}}.', { email })}</Body>
      <Field label={t('auth.code', 'Code')} value={code} onChangeText={setCode}
        keyboardType="number-pad" maxLength={6} />
      <ErrorText>{error}</ErrorText>
      {info ? <Body>{info}</Body> : null}
      <Button title={t('auth.verify', 'Confirm')} onPress={onVerify} loading={loading} />
      <Button variant="ghost" title={t('auth.resend', 'Resend code')} onPress={onResend} />
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
