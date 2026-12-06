import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { setLang, type Lang } from '../src/lib/lang';
import { colors } from './ui';

// English / Tagalog switch. Used on the sign-in, sign-up, code and home screens.
export function LanguageToggle({ align = 'flex-end' }: { align?: 'flex-end' | 'flex-start' | 'center' }) {
  const { i18n } = useTranslation();
  const cur: Lang = i18n.language === 'tl' ? 'tl' : 'en';
  const opt = (l: Lang, label: string) => (
    <Pressable key={l} accessibilityRole="button" accessibilityState={{ selected: cur === l }}
      accessibilityLabel={l === 'en' ? 'English' : 'Tagalog'} onPress={() => setLang(l)}
      style={[s.opt, cur === l && s.on]}>
      <Text style={[s.t, cur === l && s.tOn]}>{label}</Text>
    </Pressable>
  );
  return <View style={[s.wrap, { alignSelf: align }]}>{opt('en', 'English')}{opt('tl', 'Tagalog')}</View>;
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', borderWidth: 1, borderColor: colors.accent, borderRadius: 99, overflow: 'hidden' },
  opt: { minHeight: 36, paddingHorizontal: 14, justifyContent: 'center' },
  on: { backgroundColor: colors.accent },
  t: { fontSize: 14, fontWeight: '600', color: colors.accent },
  tOn: { color: '#fff' },
});
