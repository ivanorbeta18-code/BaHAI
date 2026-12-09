import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { peso } from '../src/theme';
import { parsePesos } from '../src/lib/money';
import { manilaToday } from '../src/lib/dates';
import { myHouses, type HouseRow } from '../src/lib/houses';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { HousePicker } from '../components/HousePicker';

type House = { id: string; rent_mode: 'bundled' | 'itemized'; accepts_partial: boolean; accepts_advance: boolean; rules: string | null };
const MAX_RULES = 2000;
type Amenity = { id: string; name: string; price_centavos: number };

export default function Amenities() {
  const { t } = useTranslation();
  const router = useRouter();
  const [house, setHouse] = useState<House | null>(null);
  const [owned, setOwned] = useState<HouseRow[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [items, setItems] = useState<Amenity[]>([]);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [rules, setRules] = useState('');
  const [rulesSaved, setRulesSaved] = useState(false);

  const load = useCallback(async () => { // RLS returns only this landlord's houses.
    const list = await myHouses();
    setOwned(list);
    const target = pick && list.some(x => x.id === pick) ? pick : list[0]?.id ?? null;
    if (!target) { setHouse(null); setItems([]); return; }
    const h = await supabase.from('boarding_houses')
      .select('id, rent_mode, accepts_partial, accepts_advance, rules').eq('id', target).limit(1);
    const first = (h.data?.[0] ?? null) as House | null;
    setHouse(first);
    setRules(first?.rules ?? ''); setRulesSaved(false);
    if (first) {
      const a = await supabase.from('amenities').select('id, name, price_centavos')
        .eq('house_id', first.id).eq('active', true).order('name');
      setItems((a.data ?? []) as Amenity[]);
    }
  }, [pick]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function updateHouse(patch: Partial<House>) {
    if (!house) return;
    setError(null);
    const { data, error } = await supabase.from('boarding_houses').update(patch).eq('id', house.id).select('id');
    if (error || !data?.length) return setError(t('amen.saveFail', 'Could not save. Try again.'));
    setHouse({ ...house, ...patch });
  }

  async function onSaveRules() {
    if (!house) return;
    setError(null); setRulesSaved(false);
    const value = rules.trim() ? rules.trim().slice(0, MAX_RULES) : null;
    // RLS (h_land_update) lets only this house's landlord change it; the column grant allows only these fields.
    const { data, error } = await supabase.from('boarding_houses').update({ rules: value }).eq('id', house.id).select('id');
    if (error || !data?.length) return setError(t('amen.saveFail', 'Could not save. Try again.'));
    setHouse({ ...house, rules: value }); setRulesSaved(true);
  }

  async function onAdd() {
    setError(null);
    const priceC = parsePesos(price);
    if (!house) return setError(t('invite.noHouse', 'No boarding house yet. Ask the admin.'));
    if (!name.trim()) return setError(t('amen.nameReq', 'Enter the amenity name.'));
    if (priceC === null) return setError(t('amen.priceBad', 'Enter the monthly price.'));
    setLoading(true);
    // Manila date (UTC+8) so a new amenity starts in the right month.
    const today = manilaToday();
    const { error } = await supabase.from('amenities').upsert(
      { house_id: house.id, name: name.trim(), price_centavos: priceC, active: true, starts_on: today },
      { onConflict: 'house_id,name' });
    setLoading(false);
    if (error) return setError(t('amen.saveFail', 'Could not save. Try again.'));
    setName(''); setPrice('');
    load();
  }

  async function onRemove(id: string) {
    setError(null);
    const { error } = await supabase.from('amenities').update({ active: false }).eq('id', id);
    if (error) return setError(t('amen.saveFail', 'Could not save. Try again.'));
    load();
  }

  const itemized = house?.rent_mode === 'itemized';

  return (
    <Screen>
      <Title>{t('amen.title', 'Rent settings')}</Title>
      {!house && <Body>{t('invite.noHouse', 'No boarding house yet. Ask the admin.')}</Body>}
      <HousePicker houses={owned} value={house?.id ?? null} onChange={setPick} />

      {house && (
        <>
          <Body>{t('amen.mode', 'How is rent charged?')}</Body>
          <Button title={t('amen.bundled', 'One fixed rent (everything included)')}
            variant={itemized ? 'ghost' : 'primary'} onPress={() => updateHouse({ rent_mode: 'bundled' })} />
          <Button title={t('amen.itemized', 'Rent plus separate amenities')}
            variant={itemized ? 'primary' : 'ghost'} onPress={() => updateHouse({ rent_mode: 'itemized' })} />

          <Button variant="ghost"
            title={`${t('amen.partial', 'Partial payments')}: ${house.accepts_partial ? t('on', 'On') : t('off', 'Off')}`}
            onPress={() => updateHouse({ accepts_partial: !house.accepts_partial })} />
          <Button variant="ghost"
            title={`${t('amen.advance', 'Advance payments')}: ${house.accepts_advance ? t('on', 'On') : t('off', 'Off')}`}
            onPress={() => updateHouse({ accepts_advance: !house.accepts_advance })} />

          <Title>{t('amen.list', 'Amenities')}</Title>
          {!itemized && <Body>{t('amen.ignored', 'Amenities are only charged when rent is "Rent plus separate amenities".')}</Body>}
          {items.length === 0 && <Body>{t('amen.none', 'No amenities yet.')}</Body>}
          {items.map(a => (
            <Body key={a.id}>{a.name} — {peso(a.price_centavos)}</Body>
          ))}
          {items.map(a => (
            <Button key={`rm-${a.id}`} variant="ghost"
              title={`${t('amen.remove', 'Remove')} ${a.name}`} onPress={() => onRemove(a.id)} />
          ))}

          <Field label={t('amen.name', 'Amenity (e.g. Wi-Fi)')} value={name} onChangeText={setName} autoCapitalize="words" />
          <Field label={t('amen.price', 'Monthly price (₱)')} value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
          <ErrorText>{error}</ErrorText>
          <Button title={t('amen.add', 'Add amenity')} onPress={onAdd} loading={loading} />
          <Body>{t('amen.note', 'A new amenity is charged from this month onward. Removing one stops future charges; past charges stay.')}</Body>

          <Title>{t('amen.rules', 'House rules')}</Title>
          <Body>{t('amen.rulesNote', 'Your boarders can read these, and Ask BaHAI uses them to answer questions (for example visiting hours, curfew, water and electricity).')}</Body>
          <Field label={t('amen.rulesLabel', 'Rules (up to 2,000 characters)')} value={rules}
            onChangeText={v => { setRules(v); setRulesSaved(false); }} multiline maxLength={MAX_RULES}
            style={{ minHeight: 120, textAlignVertical: 'top' }} />
          <Button title={t('amen.rulesSave', 'Save house rules')} onPress={onSaveRules} />
          {rulesSaved && <Body>{t('amen.rulesSaved', 'Saved.')}</Body>}
        </>
      )}
      {!house && <ErrorText>{error}</ErrorText>}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}