import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors } from '../src/theme';
import { TABS, tabLabel, type Tab } from '../src/lib/tabs';

// Bottom tab bar (Feature 007), drawn with plain views so it needs no icon package.
export function TabBar({ tab, role, onChange, badges = {} }:
  { tab: Tab; role: string | null; onChange: (t: Tab) => void; badges?: Partial<Record<Tab, number>> }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist">
      {TABS.map(x => {
        const on = x === tab;
        const c = on ? colors.accent : colors.muted;
        const l = tabLabel(x, role);
        const n = badges[x] ?? 0;
        return (
          <Pressable key={x} accessibilityRole="tab" accessibilityState={{ selected: on }}
            accessibilityLabel={t(l.key, l.en)} onPress={() => onChange(x)} style={s.item}>
            <View style={s.iconBox}>
              {x === 'home' ? <HomeIcon c={c} /> : x === 'houses' ? <HouseIcon c={c} /> : <PersonIcon c={c} />}
              {n > 0 && <View style={s.dot} />}
            </View>
            <Text style={[s.label, { color: c }, on && s.labelOn]}>{t(l.key, l.en)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function HomeIcon({ c }: { c: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: 0, height: 0, borderLeftWidth: 13, borderRightWidth: 13, borderBottomWidth: 10,
        borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: c }} />
      <View style={{ width: 18, height: 11, backgroundColor: c, borderBottomLeftRadius: 2, borderBottomRightRadius: 2,
        alignItems: 'center', justifyContent: 'flex-end' }}>
        <View style={{ width: 6, height: 7, backgroundColor: colors.paper, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
      </View>
    </View>
  );
}

function HouseIcon({ c }: { c: string }) {
  const win = <View style={{ width: 4, height: 4, backgroundColor: colors.paper, borderRadius: 1 }} />;
  return (
    <View style={{ width: 22, height: 21, borderWidth: 2, borderColor: c, borderRadius: 3, padding: 2,
      justifyContent: 'space-between', backgroundColor: c }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{win}{win}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{win}{win}</View>
    </View>
  );
}

function PersonIcon({ c }: { c: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 2 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c }} />
      <View style={{ width: 20, height: 9, borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: c }} />
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, paddingTop: 6 },
  item: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 4 },
  iconBox: { height: 22, justifyContent: 'flex-end' },
  dot: { position: 'absolute', top: -2, right: -6, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.bad,
    borderWidth: 1.5, borderColor: colors.paper },
  label: { fontSize: 12, fontWeight: '500' },
  labelOn: { fontWeight: '700' },
});
