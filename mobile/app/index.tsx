import { useCallback, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, RefreshControl, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { myHouses, type HouseRow } from '../src/lib/houses';
import { confirmAsync, notice } from '../src/lib/confirm';
import { myChats } from '../src/lib/chat-api';
import type { ChatRow } from '../src/lib/chat';
import { colors, radius, tap, peso } from '../src/theme';
import { homeRulesStatus, needsRead, readSummary } from '../src/lib/rules';
import { myRuleReads, ruleReaders } from '../src/lib/rules-api';
import { houseSummaries, splitCurrentPast, type AdminPay, type HouseSummary } from '../src/lib/house-payments';
import { currentHouseIds, listHouses, listPays } from '../src/lib/house-payments-api';
import { firstName, landlordStats, parseTab, type Tab } from '../src/lib/tabs';
import { TabBar } from '../components/TabBar';
import { AccountTab } from '../components/AccountTab';

type Roster = { id: string; house_id: string; move_in: string; monthly_fee_centavos: number; profiles: { name: string } | null };
type Dues = {
  membership_id: string; house_name: string;
  charged_centavos: number; paid_centavos: number; owed_centavos: number; advance_centavos: number;
};
type Past = { id: string; house_id: string; moved_out_on: string | null; boarding_houses: { name: string } | null };
type Membership = {
  id: string; house_id: string; move_in: string; monthly_fee_centavos: number;
  boarding_houses: { name: string; profiles: { name: string } | null } | null;
};
type RuleInfo = { updatedAt: string | null; count: number };
type Amenity = { house_id: string; name: string; price_centavos: number };
type AdminHouseRow = { id: string; name: string; landlord_name: string | null; boarders: number };

export default function Home() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  // Bottom tabs (Feature 007). The other screens open on top of this one, so the tab stays as it was.
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(parseTab(params.tab));
  const [myName, setMyName] = useState('');
  const [amenities, setAmenities] = useState<Amenity[]>([]); // boarder: what each house charges for
  const [adminHouses, setAdminHouses] = useState<AdminHouseRow[]>([]);
  const [houses, setHouses] = useState<Membership[]>([]);
  const [owned, setOwned] = useState<HouseRow[]>([]);
  const [roster, setRoster] = useState<Roster[]>([]);
  const [dues, setDues] = useState<Dues[] | null>(null); // null = not loaded or my_dues unavailable
  const [role, setRole] = useState<string | null>(null);
  const [past, setPast] = useState<Past[]>([]);
  const [owedBy, setOwedBy] = useState<Record<string, number>>({});
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [ruleReads, setRuleReads] = useState<Record<string, string>>({}); // boarder: membership -> last read
  const [ruleInfo, setRuleInfo] = useState<Record<string, RuleInfo>>({}); // boarder: house -> last change, rule count
  const [testHouses, setTestHouses] = useState<Set<string>>(new Set()); // boarder: survey test houses (migration 023)
  const [rulesRead, setRulesRead] = useState<Record<string, { read: number; total: number }>>({}); // landlord: per house
  const [ruleCount, setRuleCount] = useState<Record<string, number>>({}); // landlord: rules per house
  const [refreshing, setRefreshing] = useState(false);
  const [wantsLandlord, setWantsLandlord] = useState(false);
  const [admin, setAdmin] = useState({ users: 0, landlords: 0, houses: 0, pending: 0, waiting: 0 });
  // Receipts kept per boarding house, current houses first (Feature 005). undefined = loading, null = failed.
  const [byHouse, setByHouse] = useState<{ current: HouseSummary[]; past: HouseSummary[] } | null | undefined>(undefined);
  const [pays, setPays] = useState<AdminPay[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) { await supabase.auth.signOut(); return; }
    const r = await supabase.from('profiles').select('role, name').eq('id', data.user.id).single();
    const myRole = r.data?.role ?? 'boarder';
    setRole(myRole);
    setMyName(r.data?.name ?? '');
    setWantsLandlord(data.user.user_metadata?.wants_role === 'landlord');

    if (myRole === 'admin') { // Admin-only RPCs check the role inside the database.
      const [u, h, q] = await Promise.all([
        supabase.rpc('admin_users'),
        supabase.from('boarding_houses').select('id', { count: 'exact', head: true }),
        supabase.rpc('admin_archive_requests'),
      ]);
      // Deleted accounts (migration 025) are not counted. Skipped if the column is missing.
      const gone = await supabase.from('profiles').select('id').eq('active', false);
      const goneIds = new Set(gone.error ? [] : ((gone.data ?? []) as { id: string }[]).map(x => x.id));
      const users = ((u.data ?? []) as { id: string; role: string; wants_landlord: boolean }[]).filter(x => !goneIds.has(x.id));
      setAdmin({
        users: users.length,
        landlords: users.filter(x => x.role === 'landlord').length,
        waiting: users.filter(x => x.role === 'boarder' && x.wants_landlord).length,
        houses: h.count ?? 0,
        pending: ((q.data ?? []) as { status: string }[]).filter(x => x.status === 'pending').length,
      });
      // Every boarding house with its landlord and number of boarders, for the Houses tab.
      try {
        const [all, m] = await Promise.all([listHouses(),
          supabase.from('memberships').select('house_id').eq('status', 'active')]);
        const c: Record<string, number> = {};
        ((m.data ?? []) as { house_id: string }[]).forEach(x => { c[x.house_id] = (c[x.house_id] ?? 0) + 1; });
        setAdminHouses(all.map(h => ({ ...h, boarders: c[h.id] ?? 0 })));
      } catch { setAdminHouses([]); }
    }

    if (myRole === 'boarder') { // RLS already limits this to the boarder's own rows.
      const m = await supabase.from('memberships')
        .select('id, house_id, move_in, monthly_fee_centavos, boarding_houses(name, profiles(name))')
        .eq('status', 'active').order('move_in', { ascending: false });
      const mine = (m.data ?? []) as unknown as Membership[];
      setHouses(mine);

      // House rules (Feature 004), loaded on their own so a problem here never hides the rent.
      const ri = await supabase.from('boarding_houses').select('id, rules_updated_at, house_rules(count)')
        .in('id', mine.map(x => x.house_id));
      setRuleInfo(Object.fromEntries(((ri.error ? [] : ri.data ?? []) as any[]).map(x =>
        [x.id, { updatedAt: x.rules_updated_at ?? null, count: Number(x.house_rules?.[0]?.count ?? 0) }])));
      setRuleReads(await myRuleReads());

      // Survey test houses (migration 023): no house group chat there. Loaded on its own so an older
      // database without the column changes nothing.
      const th = await supabase.from('boarding_houses').select('id, is_demo').in('id', mine.map(x => x.house_id));
      setTestHouses(new Set(((th.error ? [] : th.data ?? []) as any[]).filter(x => x.is_demo).map(x => x.id)));

      // What each house charges for besides rent, for the BH tab. Loaded on its own too.
      const am = await supabase.from('amenities').select('house_id, name, price_centavos')
        .eq('active', true).in('house_id', mine.map(x => x.house_id)).order('name');
      setAmenities(am.error ? [] : (am.data ?? []) as Amenity[]);

      // Real dues: charges minus payments, computed in the database (migration 005).
      const d = await supabase.rpc('my_dues');
      setDues(d.error ? null : ((d.data ?? []) as Dues[]).map(x => ({
        ...x,
        charged_centavos: Number(x.charged_centavos), paid_centavos: Number(x.paid_centavos),
        owed_centavos: Number(x.owed_centavos), advance_centavos: Number(x.advance_centavos),
      })));

      // Archived houses stay visible to the boarder who owns them.
      const o = await supabase.from('memberships')
        .select('id, house_id, moved_out_on, boarding_houses(name)')
        .eq('status', 'archived').order('moved_out_on', { ascending: false });
      setPast((o.data ?? []) as unknown as Past[]);
    }

    if (myRole === 'landlord') { // RLS returns only this landlord's houses and active boarders.
      const ownedList = await myHouses();
      setOwned(ownedList);
      // Sample houses from the landlord test code (migration 024) carry a note. Loaded on its own so an
      // older database without the column changes nothing.
      const oh = await supabase.from('boarding_houses').select('id, is_demo').in('id', ownedList.map(x => x.id));
      setTestHouses(new Set(((oh.error ? [] : oh.data ?? []) as any[]).filter(x => x.is_demo).map(x => x.id)));
      const b = await supabase.from('memberships')
        .select('id, house_id, move_in, monthly_fee_centavos, profiles!boarder_id(name)')
        .eq('status', 'active').order('move_in', { ascending: false });
      const list = (b.data ?? []) as unknown as Roster[];
      setRoster(list);

      // Paid / owes status per boarder, from the database.
      const map: Record<string, number> = {};
      for (const h of Array.from(new Set(list.map(x => x.house_id)))) {
        const d = await supabase.rpc('house_dues', { p_house: h });
        ((d.data ?? []) as any[]).forEach(x => { map[x.membership_id] = Number(x.owed_centavos); });
      }
      setOwedBy(map);

      // Who has read the latest house rules (Feature 004).
      const reads: Record<string, { read: number; total: number }> = {};
      for (const h of ownedList) {
        try { const x = readSummary(await ruleReaders(h.id)); reads[h.id] = { read: x.read, total: x.total }; } catch { /* leave out */ }
      }
      setRulesRead(reads);

      // How many rules each house has, so the home count changes as soon as a rule is added or removed.
      const counts: Record<string, number> = {};
      if (ownedList.length) {
        const rc = await supabase.from('house_rules').select('house_id').in('house_id', ownedList.map(h => h.id));
        ((rc.data ?? []) as { house_id: string }[]).forEach(x => { counts[x.house_id] = (counts[x.house_id] ?? 0) + 1; });
      }
      setRuleCount(counts);
    }

    // Chats with unread counts (Feature 002).
    try { setChats(await myChats()); } catch { setChats([]); }

    // Receipts per boarding house, current houses first (Feature 005). RLS limits each role to its own records.
    // Loaded on their own so a problem here hides nothing else.
    try {
      const [hs, ps, cur] = await Promise.all([listHouses(), listPays(),
        myRole === 'admin' ? Promise.resolve(null) : currentHouseIds(data.user.id)]);
      // Admin: every house is current. Others: houses with no receipts are left off the home screen.
      const all = houseSummaries(hs, ps).filter(h => myRole === 'admin' || h.count > 0);
      setPays(ps);
      setByHouse(splitCurrentPast(all, cur ?? hs.map(h => h.id)));
    } catch { setByHouse(null); }
  }, []);

  // Reload every time the screen is focused, so it refreshes after joining a house or recording a payment.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const isLandlord = role === 'landlord';
  const monthlyTotal = houses.reduce((a, h) => a + h.monthly_fee_centavos, 0);
  const owedTotal = (dues ?? []).reduce((a, d) => a + d.owed_centavos, 0);
  const advanceTotal = (dues ?? []).reduce((a, d) => a + d.advance_centavos, 0);
  const duesFor = (membershipId: string) => dues?.find(d => d.membership_id === membershipId);
  const unreadIn = (houseId: string, membershipId: string | null) =>
    chats.find(c => c.house_id === houseId && c.membership_id === membershipId)?.unread ?? 0;
  const privateUnread = (houseId: string) =>
    chats.filter(c => c.house_id === houseId && c.membership_id).reduce((a, c) => a + c.unread, 0);
  const badge = (n: number) => (n > 0 ? `  (${n})` : '');
  const openChat = (house: string, membership: string | null, title: string, readOnly = false) =>
    router.push({ pathname: '/chat', params: {
      house, title, ...(membership ? { membership } : {}), ...(readOnly ? { readOnly: '1' } : {}) } });
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';
  const rulesUnread = (h: Membership) =>
    needsRead(ruleInfo[h.house_id]?.updatedAt ?? null, ruleReads[h.id] ?? null, ruleInfo[h.house_id]?.count ?? 0);
  // Landlord home: "House rules · 3 rules, 0 of 1 read" (nothing extra while the house has no rules).
  const rulesNote = (houseId: string) => {
    const st = homeRulesStatus(ruleCount[houseId] ?? 0, rulesRead[houseId]?.read ?? 0, rulesRead[houseId]?.total ?? 0);
    if (st.kind === 'none') return '';
    if (st.kind === 'count') return `  ·  ${t('rules.homeCount', '{{count}} rules', { count: st.count })}`;
    return `  ·  ${t('rules.homeCountRead', '{{count}} rules, {{read}} of {{total}} read', st)}`;
  };
  const openRules = (house: string, name: string, membership?: string) =>
    router.push({ pathname: '/rules', params: { house, name, ...(membership ? { membership } : {}) } });
  const unreadRules = houses.filter(rulesUnread);

  // Landlord overview: group boarders by house (houses with no boarders still show).
  const groups = owned.map(h => ({ house: h, boarders: roster.filter(b => b.house_id === h.id) }));
  const orphan = roster.filter(b => !owned.some(h => h.id === b.house_id));
  if (orphan.length) groups.push({ house: { id: 'other', name: '—' }, boarders: orphan });

  async function askMoveOut(b: Roster) {
    const owed = owedBy[b.id] ?? 0;
    const warn = owed > 0
      ? t('moveout.owes', 'This boarder still owes {{amt}}.', { amt: peso(owed) }) + '\n\n' : '';
    const ok = await confirmAsync(
      t('moveout.title', 'Move out this boarder?'),
      warn + t('moveout.body', 'Their records will be archived and hidden from you. They can still see their own records.'),
      t('moveout.confirm', 'Move out'), t('cancel', 'Cancel'));
    if (!ok) return;
    const { error } = await supabase.rpc('move_out', { p_membership: b.id });
    if (error) notice(t('amen.saveFail', 'Could not save. Try again.'));
    else load();
  }

  const stats = landlordStats(owned, roster, owedBy);
  const chatUnread = chats.reduce((a, c) => a + c.unread, 0);
  const scroll = useRef<ScrollViewInstance>(null);
  const go = (x: Tab) => { setTab(x); scroll.current?.scrollTo({ y: 0, animated: false }); };
  const advanceFor = (membershipId: string) => duesFor(membershipId)?.advance_centavos ?? 0;

  const Stat = ({ label, value, warn, onPress }: { label: string; value: string | number; warn?: boolean; onPress?: () => void }) => (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={s.stat}>
      <Text style={[s.statV, warn && { color: colors.warn }]}>{value}</Text>
      <Text style={s.muted}>{label}</Text>
    </Pressable>
  );
  const Action = ({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) => (
    <Pressable accessibilityRole="button" style={primary ? s.btn : s.btnGhost} onPress={onPress}>
      <Text style={primary ? s.btnT : s.btnGhostT}>{label}</Text>
    </Pressable>
  );

  // Receipts are kept under their own boarding house, never mixed in one list (Feature 005).
  const receipts = (
    <>
      <Text style={s.h}>{role === 'admin' ? t('pays.title', 'Payments by boarding house') : t('recent')}</Text>
      {byHouse === null && <Text style={s.muted}>{t('admin.loadFail', 'Could not load. Try again.')}</Text>}
      {byHouse && byHouse.current.length + byHouse.past.length === 0 && (
        <Text style={s.muted}>{role === 'admin' ? t('admin.noHouses', 'No boarding houses yet.') : t('home.noPayments', 'No payments recorded yet.')}</Text>
      )}
      {byHouse && (['current', 'past'] as const).map(part => byHouse[part].length === 0 ? null : (
        <View key={part} style={{ gap: 8 }}>
          {byHouse.past.length > 0 && (
            <Text style={s.hs}>{part === 'current' ? t('pays.current', 'Current boarding houses') : t('pays.past', 'Past boarding houses')}</Text>
          )}
          {byHouse[part].map(h => (
            <View key={h.id} style={s.card}>
              <Pressable accessibilityRole="button" style={s.cardRow}
                onPress={() => router.push({ pathname: '/payments', params: { house: h.id } })}>
                <View style={{ flexShrink: 1 }}>
                  <Text style={[s.body, { fontWeight: '700' }]}>{h.name}</Text>
                  <Text style={s.muted}>{h.count === 1 ? t('pays.oneReceipt', '1 receipt') : t('pays.receipts', '{{count}} receipts', { count: h.count })}</Text>
                </View>
                <Text style={[s.chip, h.waiting > 0 && s.warn]}>{peso(h.total)}</Text>
              </Pressable>
              {/* Landlords and boarders also see the house's latest receipts right here. */}
              {role !== 'admin' && pays.filter(p => p.house_id === h.id).slice(0, 3).map(item => (
                <Pressable key={item.id} accessibilityRole="button" style={s.li}
                  onPress={() => router.push({ pathname: '/receipt', params: { id: item.id } })}>
                  <Text style={[s.body, { flexShrink: 1 }]}>{new Date(item.paid_at).toLocaleDateString(locale)}  {role === 'landlord' && item.boarder_name ? `${item.boarder_name}  ` : ''}{peso(item.amount_centavos)}</Text>
                  <Text style={[s.chip, item.status === 'pending' && s.warn]}>{item.status === 'confirmed' ? t('paid') : t('confirm')}</Text>
                </Pressable>
              ))}
              {role !== 'admin' && h.count > 3 && (
                <Pressable accessibilityRole="button" style={{ minHeight: tap, justifyContent: 'center' }}
                  onPress={() => router.push({ pathname: '/payments', params: { house: h.id } })}>
                  <Text style={s.link}>{t('pays.seeAll', 'See all {{count}} receipts', { count: h.count })}</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      ))}
    </>
  );

  // ---------- Home: the overview ----------
  const home = (
    <>
      <View style={s.hero}>
        <Text style={s.heroBrand}>BaHAI</Text>
        <Text style={s.heroHi}>{firstName(myName) ? t('tabs.hi', 'Hi, {{name}}', { name: firstName(myName) }) : t('tabs.welcome', 'Welcome')}</Text>
      </View>

      {role === 'boarder' && wantsLandlord && houses.length === 0 && (
        <View style={[s.card, { backgroundColor: colors.warnSoft }]}>
          <Text style={s.body}>{t('home.landlordWait', 'Your landlord account is waiting for the admin. You can still use BaHAI as a boarder meanwhile.')}</Text>
        </View>
      )}

      {role === 'boarder' && houses.length === 0 && (
        <Action primary label={t('join.title', 'Join a boarding house')} onPress={() => router.push('/join')} />
      )}

      {role === 'boarder' && houses.length > 0 && (
        <>
          {unreadRules.map(h => (
            <Pressable key={`rules-${h.id}`} accessibilityRole="button" style={[s.card, { backgroundColor: colors.warnSoft }]}
              onPress={() => openRules(h.house_id, h.boarding_houses?.name ?? '', h.id)}>
              <Text style={s.body}>
                {ruleReads[h.id]
                  ? t('rules.bannerChanged', 'The house rules of {{house}} changed. Tap to read them.', { house: h.boarding_houses?.name ?? '' })
                  : t('rules.bannerNew', 'Please read the house rules of {{house}}.', { house: h.boarding_houses?.name ?? '' })}
              </Text>
            </Pressable>
          ))}
          <View style={s.owe}>
            {dues ? (
              <>
                <Text style={s.oweL}>{houses.length > 1 ? t('tabs.oweAll', 'You owe, all boarding houses') : t('youOwe', 'You owe')}</Text>
                <Text style={s.oweV}>{peso(owedTotal)}</Text>
                {advanceTotal > 0 && <Text style={s.oweL}>{t('home.advance', 'Paid in advance')}: {peso(advanceTotal)}</Text>}
              </>
            ) : (
              <>
                <Text style={s.oweL}>{t('home.monthly', 'Monthly rent')}</Text>
                <Text style={s.oweV}>{peso(monthlyTotal)}</Text>
              </>
            )}
          </View>

          <Text style={s.h}>{t('tabs.currentHouses', 'Current boarding houses')}</Text>
          <View style={s.grid}>
            {houses.map(h => {
              const owed = duesFor(h.id)?.owed_centavos;
              return (
                <Pressable key={h.id} accessibilityRole="button" style={s.tile} onPress={() => go('houses')}>
                  <Text style={[s.body, { fontWeight: '700' }]} numberOfLines={2}>{h.boarding_houses?.name ?? '—'}</Text>
                  {owed !== undefined
                    ? <Text style={[s.chip, owed > 0 && s.warn, { alignSelf: 'flex-start' }]}>{owed > 0 ? `${t('home.owes', 'Owes')} ${peso(owed)}` : t('home.paidUp', 'Paid up')}</Text>
                    : <Text style={s.muted}>{t('home.fee', 'Monthly fee')}: {peso(h.monthly_fee_centavos)}</Text>}
                  <Text style={s.link}>{t('tabs.details', 'Details')} ›</Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable accessibilityRole="button" style={s.ai} onPress={() => router.push('/assistant')}>
            <View style={s.aiDot}><Text style={s.aiDotT}>AI</Text></View>
            <View style={{ flexShrink: 1 }}>
              <Text style={s.btnT}>{t('ai.open', 'Ask BaHAI about my rent')}</Text>
              <Text style={s.aiSub}>{t('tabs.aiSub', 'Questions about what you owe, due dates and house rules')}</Text>
            </View>
          </Pressable>
        </>
      )}

      {isLandlord && (
        <>
          <View style={s.grid}>
            <Stat label={t('admin.houses', 'Boarding houses')} value={stats.houses} onPress={() => go('houses')} />
            <Stat label={t('home.boarders', 'Boarders')} value={stats.boarders} onPress={() => go('houses')} />
            <Stat label={t('home.unpaidCount', 'Unpaid')} value={stats.unpaid} warn={stats.unpaid > 0} onPress={() => go('houses')} />
            <Stat label={t('tabs.toCollect', 'Still to collect')} value={peso(stats.toCollect)} warn={stats.toCollect > 0} />
          </View>
          {chatUnread > 0 && (
            <Pressable accessibilityRole="button" style={[s.card, { backgroundColor: colors.accentSoft }]} onPress={() => go('houses')}>
              <Text style={s.body}>{t('tabs.unreadMsgs', '{{count}} unread messages. Open your boarding houses to read them.', { count: chatUnread })}</Text>
            </Pressable>
          )}
          <Action primary label={t('invite.title', 'Invite a boarder')} onPress={() => router.push('/invite')} />
          <View style={s.row2}>
            <View style={{ flex: 1 }}><Action label={t('amen.title', 'Rent settings')} onPress={() => router.push('/amenities')} /></View>
            <View style={{ flex: 1 }}><Action label={t('arch.title', 'Past boarders')} onPress={() => router.push('/archive')} /></View>
          </View>
          {owned.length === 0 && <Text style={s.muted}>{t('invite.noHouse', 'No boarding house yet. Ask the admin.')}</Text>}
        </>
      )}

      {role === 'admin' && (
        <>
          <View style={s.grid}>
            <Stat label={t('admin.statUsers', 'Users')} value={admin.users} onPress={() => router.push('/admin-users')} />
            <Stat label={t('admin.statLandlords', 'Landlords')} value={admin.landlords} onPress={() => router.push('/admin-users')} />
            <Stat label={t('admin.houses', 'Boarding houses')} value={admin.houses} onPress={() => go('houses')} />
            <Stat label={t('tabs.waiting', 'Waiting for you')} value={admin.waiting + admin.pending} warn={admin.waiting + admin.pending > 0} />
          </View>
          <Action primary label={`${t('admin.users', 'Users and roles')}${admin.waiting ? `  (${admin.waiting})` : ''}`} onPress={() => router.push('/admin-users')} />
          <Action label={`${t('admin.archive', 'Archive access requests')}${admin.pending ? `  (${admin.pending})` : ''}`} onPress={() => router.push('/admin-archive')} />
          <Action label={t('pays.title', 'Payments by boarding house')} onPress={() => router.push('/payments')} />
        </>
      )}

      {receipts}
    </>
  );

  // ---------- BH / Houses: every detail of each boarding house ----------
  const housesTab = (
    <>
      <Text style={s.title}>{role === 'admin' ? t('admin.houses', 'Boarding houses') : t('home.myHouses', 'My boarding houses')}</Text>

      {role === 'boarder' && (
        <>
          {houses.length === 0 && (
            <>
              <Text style={s.muted}>{t('tabs.noHouse', 'You have not joined a boarding house yet.')}</Text>
              <Action primary label={t('join.title', 'Join a boarding house')} onPress={() => router.push('/join')} />
            </>
          )}
          {houses.map(h => (
            <View key={h.id} style={s.card}>
              <Text style={s.hs}>{h.boarding_houses?.name ?? '—'}</Text>
              {testHouses.has(h.house_id) && (
                <Text style={s.muted}>{t('home.testHouse', 'This is a test boarding house for trying BaHAI. Its payments and charges are sample data.')}</Text>
              )}
              <View style={s.facts}>
                {h.boarding_houses?.profiles?.name
                  ? <Fact label={t('home.landlord', 'Landlord')} value={h.boarding_houses.profiles.name} /> : null}
                <Fact label={t('home.moveIn', 'Move-in')} value={new Date(h.move_in).toLocaleDateString(locale)} />
                <Fact label={t('home.fee', 'Monthly fee')} value={peso(h.monthly_fee_centavos)} />
                {duesFor(h.id) && <Fact label={t('youOwe', 'You owe')} value={peso(duesFor(h.id)!.owed_centavos)} warn={duesFor(h.id)!.owed_centavos > 0} />}
                {advanceFor(h.id) > 0 && <Fact label={t('home.advance', 'Paid in advance')} value={peso(advanceFor(h.id))} />}
              </View>
              {amenities.some(a => a.house_id === h.house_id) && (
                <>
                  <Text style={[s.muted, { marginTop: 6 }]}>{t('tabs.amenities', 'Amenities offered')}</Text>
                  {amenities.filter(a => a.house_id === h.house_id).map(a => (
                    <Text key={a.name} style={s.body}>{a.name}  ·  {peso(a.price_centavos)}</Text>
                  ))}
                </>
              )}
              <View style={s.links}>
                <Pressable accessibilityRole="button" style={s.lang}
                  onPress={() => openRules(h.house_id, h.boarding_houses?.name ?? '', h.id)}>
                  <Text style={s.link}>{t('rules.title', 'House rules')}{rulesUnread(h) ? `  · ${t('rules.new', 'New')}` : ''}</Text>
                </Pressable>
                {!testHouses.has(h.house_id) && (
                  <Pressable accessibilityRole="button" style={s.lang}
                    onPress={() => openChat(h.house_id, null, h.boarding_houses?.name ?? '')}>
                    <Text style={s.link}>{t('chat.house', 'House chat')}{badge(unreadIn(h.house_id, null))}</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" style={s.lang}
                  onPress={() => openChat(h.house_id, h.id, h.boarding_houses?.profiles?.name ?? t('home.landlord', 'Landlord'))}>
                  <Text style={s.link}>{t('chat.messageLandlord', 'Message landlord')}{badge(unreadIn(h.house_id, h.id))}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={s.lang}
                  onPress={() => router.push({ pathname: '/payments', params: { house: h.house_id } })}>
                  <Text style={s.link}>{t('pays.open', 'Payments and receipts')}</Text>
                </Pressable>
              </View>
            </View>
          ))}
          {houses.length > 0 && (
            <Pressable accessibilityRole="button" style={s.lang} onPress={() => router.push('/join')}>
              <Text style={s.link}>{t('join.another', 'Join another boarding house')}</Text>
            </Pressable>
          )}
          {past.length > 0 && (
            <>
              <Text style={s.h}>{t('home.past', 'Past boarding houses')}</Text>
              {past.map(p => (
                <View key={p.id} style={s.card}>
                  <Text style={s.hs}>{p.boarding_houses?.name ?? '—'}</Text>
                  {p.moved_out_on
                    ? <Text style={s.muted}>{t('home.movedOut', 'Moved out')}: {new Date(p.moved_out_on).toLocaleDateString(locale)}</Text> : null}
                  <Pressable accessibilityRole="button" style={s.lang}
                    onPress={() => openChat(p.house_id, p.id, p.boarding_houses?.name ?? '', true)}>
                    <Text style={s.link}>{t('chat.readOnlyList', 'Messages (read only)')}{badge(unreadIn(p.house_id, p.id))}</Text>
                  </Pressable>
                </View>
              ))}
            </>
          )}
        </>
      )}

      {isLandlord && (
        <>
          <Action primary label={t('invite.title', 'Invite a boarder')} onPress={() => router.push('/invite')} />
          {owned.length === 0 && <Text style={s.muted}>{t('invite.noHouse', 'No boarding house yet. Ask the admin.')}</Text>}
          {groups.map(({ house, boarders }) => {
            const unpaid = boarders.filter(b => (owedBy[b.id] ?? 0) > 0).length;
            return (
              <View key={house.id} style={{ gap: 8 }}>
                <Text style={s.h}>{house.name}</Text>
                {testHouses.has(house.id) && (
                  <Text style={s.muted}>{t('home.testHouseLandlord', 'This is a sample boarding house for trying BaHAI. Its boarders, payments and messages are sample data.')}</Text>
                )}
                <Text style={s.muted}>
                  {t('home.boarders', 'Boarders')}: {boarders.length}  ·  {t('home.paidCount', 'Paid')}: {boarders.length - unpaid}  ·  {t('home.unpaidCount', 'Unpaid')}: {unpaid}
                </Text>
                {house.id !== 'other' && (
                  <View style={s.cardRow}>
                    <Pressable accessibilityRole="button" style={s.lang} onPress={() => openChat(house.id, null, house.name)}>
                      <Text style={s.link}>{t('chat.house', 'House chat')}{badge(unreadIn(house.id, null))}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" style={s.lang}
                      onPress={() => router.push({ pathname: '/messages', params: { house: house.id, name: house.name } })}>
                      <Text style={s.link}>{t('chat.messages', 'Messages')}{badge(privateUnread(house.id))}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" style={s.lang} onPress={() => openRules(house.id, house.name)}>
                      <Text style={s.link}>{t('rules.title', 'House rules')}{rulesNote(house.id)}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" style={s.lang}
                      onPress={() => router.push({ pathname: '/payments', params: { house: house.id } })}>
                      <Text style={s.link}>{t('pays.open', 'Payments and receipts')}</Text>
                    </Pressable>
                  </View>
                )}
                {boarders.length === 0 && <Text style={s.muted}>{t('home.noBoarders', 'No boarders yet. Create an invite code.')}</Text>}
                {boarders.map(b => (
                  <Pressable key={b.id} accessibilityRole="button" style={s.card}
                    onPress={() => router.push({ pathname: '/record', params: {
                      membership: b.id, fee: String(b.monthly_fee_centavos), name: b.profiles?.name ?? '' } })}>
                    <Text style={s.hs}>{b.profiles?.name ?? '—'}</Text>
                    <Text style={s.body}>{t('home.fee', 'Monthly fee')}: {peso(b.monthly_fee_centavos)}</Text>
                    <Text style={s.muted}>{t('home.moveIn', 'Move-in')}: {new Date(b.move_in).toLocaleDateString(locale)}</Text>
                    {owedBy[b.id] !== undefined && (
                      <Text style={[s.chip, owedBy[b.id] > 0 && s.warn, { alignSelf: 'flex-start' }]}>
                        {owedBy[b.id] > 0 ? `${t('home.owes', 'Owes')} ${peso(owedBy[b.id])}` : t('home.paidUp', 'Paid up')}
                      </Text>
                    )}
                    <View style={s.cardRow}>
                      <Text style={s.link}>{t('record.title', 'Record a payment')}</Text>
                      <Pressable accessibilityRole="button" hitSlop={8} style={s.lang} onPress={() => askMoveOut(b)}>
                        <Text style={s.danger}>{t('moveout.action', 'Move out')}</Text>
                      </Pressable>
                    </View>
                  </Pressable>
                ))}
              </View>
            );
          })}
          <View style={s.row2}>
            <View style={{ flex: 1 }}><Action label={t('amen.title', 'Rent settings')} onPress={() => router.push('/amenities')} /></View>
            <View style={{ flex: 1 }}><Action label={t('arch.title', 'Past boarders')} onPress={() => router.push('/archive')} /></View>
          </View>
        </>
      )}

      {role === 'admin' && (
        <>
          <Action primary label={t('admin.newHouse', 'Create boarding house')} onPress={() => router.push('/admin-houses')} />
          {adminHouses.length === 0 && <Text style={s.muted}>{t('admin.noHouses', 'No boarding houses yet.')}</Text>}
          {adminHouses.map(h => (
            <View key={h.id} style={s.card}>
              <Text style={s.hs}>{h.name}</Text>
              <View style={s.facts}>
                <Fact label={t('home.landlord', 'Landlord')} value={h.landlord_name ?? '—'} />
                <Fact label={t('home.boarders', 'Boarders')} value={String(h.boarders)} />
              </View>
              <Pressable accessibilityRole="button" style={s.lang}
                onPress={() => router.push({ pathname: '/payments', params: { house: h.id } })}>
                <Text style={s.link}>{t('pays.open', 'Payments and receipts')}</Text>
              </Pressable>
            </View>
          ))}
        </>
      )}
    </>
  );

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={s.screen}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}>
        {role === null ? null : tab === 'home' ? home : tab === 'houses' ? housesTab : (
          <>
            <Text style={s.title}>{t('tabs.account', 'Account')}</Text>
            <AccountTab role={role} owedCentavos={owedTotal} onNameChanged={setMyName} />
          </>
        )}
      </ScrollView>
      <TabBar tab={tab} role={role} onChange={go}
        badges={{ houses: role === 'admin' ? 0 : chatUnread + unreadRules.length }} />
    </SafeAreaView>
  );
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <View style={s.fact}>
      <Text style={s.muted}>{label}</Text>
      <Text style={[s.body, { fontWeight: '600' }, warn && { color: colors.warn }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  screen: { padding: 16, paddingBottom: 32, gap: 12 },
  title: { fontSize: 24, fontWeight: '800', color: colors.ink },
  hero: { backgroundColor: colors.accent, borderRadius: radius + 4, padding: 18, gap: 2 },
  heroBrand: { fontSize: 24, fontWeight: '800', color: '#fff' },
  heroHi: { fontSize: 16, color: '#E6F0ED' },
  owe: { backgroundColor: colors.ink, borderRadius: radius + 4, padding: 18, gap: 4 },
  oweL: { fontSize: 14, color: '#C9D1D8' },
  oweV: { fontSize: 34, fontWeight: '800', color: '#fff' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 6 },
  stat: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 2 },
  statV: { fontSize: 24, fontWeight: '800', color: colors.ink },
  ai: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.accent, borderRadius: radius + 4, padding: 16 },
  aiDot: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  aiDotT: { fontSize: 14, fontWeight: '800', color: colors.accent },
  aiSub: { fontSize: 13, color: '#E6F0ED' },
  row2: { flexDirection: 'row', gap: 10 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 20, marginTop: 4 },
  fact: { minWidth: 120, gap: 1 },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, marginTop: 4 },
  lang: { minHeight: tap, justifyContent: 'center' },
  btn: { minHeight: tap, borderRadius: radius, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  btnT: { color: '#fff', fontSize: 16, fontWeight: '600' },
  btnGhost: { minHeight: tap, borderRadius: radius, borderWidth: 1, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  btnGhostT: { color: colors.accent, fontSize: 16, fontWeight: '600' },
  card: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, gap: 4 },
  cardRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 16 },
  big: { fontSize: 30, fontWeight: '700', color: colors.ink },
  h: { fontSize: 17, fontWeight: '700', color: colors.ink, marginTop: 8 }, hs: { fontSize: 18, fontWeight: '700', color: colors.ink },
  body: { fontSize: 16, color: colors.ink }, muted: { fontSize: 13, color: colors.muted },
  link: { fontSize: 15, fontWeight: '500', color: colors.accent }, danger: { fontSize: 15, fontWeight: '500', color: colors.warn },
  li: { minHeight: tap, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.line },
  chip: { fontSize: 13, fontWeight: '500', color: colors.accent, backgroundColor: colors.accentSoft, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 99, overflow: 'hidden' },
  warn: { color: colors.warn, backgroundColor: colors.warnSoft },
});
