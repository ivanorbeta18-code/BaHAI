import { useEffect, useState } from 'react';
import { Share, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { myHouses, type HouseRow } from '../src/lib/houses';
import { manilaToday } from '../src/lib/dates';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { HousePicker } from '../components/HousePicker';

export default function Invite() {
  const { t } = useTranslation();
  const router = useRouter();
  const [houses, setHouses] = useState<HouseRow[]>([]);
  const [houseId, setHouseId] = useState<string | null>(null);
  const [fee, setFee] = useState('');
  const [moveIn, setMoveIn] = useState(manilaToday());
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => { // RLS returns only this landlord's houses.
    myHouses().then(list => { setHouses(list); setHouseId(list[0]?.id ?? null); });
  }, []);

  async function onCreate() {
    setError(null); setCode(null);
    const pesos = parseFloat(fee);
    if (!houseId) return setError(t('invite.noHouse', 'No boarding house yet. Ask the admin.'));
    if (!(pesos >= 0)) return setError(t('invite.feeBad', 'Enter the monthly fee.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(moveIn)) return setError(t('invite.dateBad', 'Use the date format YYYY-MM-DD.'));
    setLoading(true);
    const { data, error } = await supabase.rpc('create_invite', {
      p_house: houseId, p_fee: Math.round(pesos * 100), p_move_in: moveIn,
    });
    setLoading(false);
    if (error) return setError(error.message);
    setCode(typeof data === 'string' ? data : (data?.code ?? JSON.stringify(data)));
  }

  async function onShare() {
    if (!code) return;
    const house = houses.find(h => h.id === houseId)?.name ?? '';
    const message = t('invite.shareMsg', 'Join {{house}} on BaHAI with this invite code: {{code}}', { house, code });
    try {
      if (Platform.OS === 'web') await globalThis.navigator?.clipboard?.writeText(code);
      else await Share.share({ message });
    } catch { /* user closed the share sheet */ }
  }

  return (
    <Screen>
      <Title>{t('invite.title', 'Invite a boarder')}</Title>
      <HousePicker houses={houses} value={houseId} onChange={id => { setHouseId(id); setCode(null); }} />
      <Field label={t('invite.fee', 'Monthly fee (₱)')} value={fee} onChangeText={setFee} keyboardType="decimal-pad" />
      <Field label={t('invite.moveIn', 'Move-in date (YYYY-MM-DD)')} value={moveIn} onChangeText={setMoveIn}
        keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'} maxLength={10} />
      <ErrorText>{error}</ErrorText>
      {code ? <Title>{code}</Title> : null}
      {code ? <Body>{t('invite.code', 'Code (shown once)')}</Body> : null}
      {code ? <Button variant="ghost" title={Platform.OS === 'web' ? t('invite.copy', 'Copy code') : t('invite.share', 'Share code')} onPress={onShare} /> : null}
      <Button title={t('invite.create', 'Create code')} onPress={onCreate} loading={loading} />
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
