// Privacy notice for the Data Privacy Act of 2012 (RA 10173).
// Change PRIVACY_VERSION whenever the notice changes: every user is then asked to agree again.

export const PRIVACY_VERSION = '2026-12-15'; // 2026-12-08: added Ask BaHAI (Feature 003). 2026-12-15: Ask BaHAI now uses Google Gemini.

// The AI provider behind Ask BaHAI (see bahai-backend/lib/models.ts). If the backend switches provider,
// change AI_PROVIDER and AI_PROVIDER_USE, then bump PRIVACY_VERSION so everyone is asked again.
const AI_PROVIDER = 'Google (Gemini)';
const AI_PROVIDER_USE = {
  en: "Ask BaHAI uses Google's free service, so Google may keep what is sent, use it to improve its products, and have people at Google read it.",
  tl: 'Libreng serbisyo ng Google ang gamit ng Magtanong kay BaHAI, kaya puwedeng itago ng Google ang ipinadala, gamitin ito para mapabuti ang mga produkto nito, at ipabasa ito sa mga tao sa Google.',
};

// Fill in before real landlords use the app: who to contact about personal data.
export const PRIVACY_CONTACT = '';

type Section = { h: string; p: string };

const en: Section[] = [
  { h: 'Who we are', p: 'BaHAI is a boarding house rent manager made as a CS 315 student project. It is run by the BaHAI admin, who is responsible for the personal data in the app.' },
  { h: 'What we collect', p: 'Your name, email address and password (stored scrambled, never readable); whether you are a boarder or landlord; your boarding houses, move-in and move-out dates and monthly fee; payments, receipts, corrections and messages about payments; your app language; and, if you allow notifications, a notification token for your phone.' },
  { h: 'Why we use it', p: 'Only to run the app: to keep track of rent and dues, show receipts, let boarders confirm payments, send rent reminders and correction alerts, and keep a record of every change to a payment. We do not sell your data, show ads or use it for anything else.' },
  { h: 'Who can see it', p: 'You see your own records. Your landlord sees your records while you live in their boarding house. After you move out, your records are hidden from the landlord; they can only see them again for 30 days, read-only, if the admin approves a request with a reason. The admin can see accounts and houses to manage the app.' },
  { h: 'Where it is stored', p: 'In a Supabase database in Sydney, Australia, and on Vercel servers that send reminders. Every account can only reach its own data, enforced by the database itself. Notifications go through Expo\'s push service.' },
  { h: 'Ask BaHAI (AI assistant)', p: `If you are a boarder and use Ask BaHAI, your question, any photo or voice recording you add, and your own records (your name, houses, landlord's name, dues, payments, receipts and house rules) are sent to the AI provider ${AI_PROVIDER} to turn voice into text and produce the answer. ${AI_PROVIDER_USE.en} BaHAI itself does not save the photos, recordings or conversations; it only counts how many questions you ask each day. The assistant cannot see other boarders' data and cannot change any record. Using it is optional, so leave out anything you don't want the AI provider to see.` },
  { h: 'How long we keep it', p: 'For as long as your account exists, so payment history stays complete for both you and your landlord. Records of moved-out boarders are archived, not deleted.' },
  { h: 'Your rights', p: 'You may ask to see, correct or delete your data, or object to how it is used. If you think your data was mishandled, you may complain to the National Privacy Commission (privacy.gov.ph).' },
];

const tl: Section[] = [
  { h: 'Sino kami', p: 'Ang BaHAI ay app para sa upa sa boarding house, ginawa bilang student project sa CS 315. Pinapatakbo ito ng BaHAI admin, na responsable sa personal na datos sa app.' },
  { h: 'Ano ang kinokolekta namin', p: 'Ang pangalan, email at password mo (naka-hash, hindi nababasa); kung boarder ka o may-ari; ang mga boarding house mo, petsa ng paglipat papasok at paalis, at buwanang bayad; mga bayad, resibo, pagtatama at mensahe tungkol sa bayad; ang wika ng app; at kung papayagan mo ang notification, isang notification token ng phone mo.' },
  { h: 'Bakit namin ito ginagamit', p: 'Para lang patakbuhin ang app: subaybayan ang upa at bayarin, ipakita ang resibo, hayaang kumpirmahin ng boarder ang bayad, magpadala ng paalala sa upa at abiso sa pagtatama, at itala ang bawat pagbabago sa bayad. Hindi namin ibinebenta ang datos mo, walang ads, at hindi ito ginagamit sa iba.' },
  { h: 'Sino ang nakakakita', p: 'Nakikita mo ang sarili mong records. Nakikita ng may-ari ang records mo habang nakatira ka sa boarding house niya. Pag-alis mo, itinatago ang records mo sa may-ari; makikita lang niya ulit nang 30 araw, basa lang, kung aprubahan ng admin ang hiling niya na may dahilan. Nakikita ng admin ang mga account at bahay para mapatakbo ang app.' },
  { h: 'Saan ito nakatago', p: 'Sa Supabase database sa Sydney, Australia, at sa mga server ng Vercel na nagpapadala ng paalala. Bawat account ay sariling datos lang ang naaabot, at ang database mismo ang nagbabantay nito. Dumadaan ang mga notification sa push service ng Expo.' },
  { h: 'Magtanong kay BaHAI (AI assistant)', p: `Kung boarder ka at gagamitin mo ang Magtanong kay BaHAI, ang tanong mo, anumang litrato o recording ng boses na idaragdag mo, at ang sarili mong records (pangalan mo, mga bahay, pangalan ng may-ari, bayarin, bayad, resibo at patakaran ng bahay) ay ipinapadala sa AI provider na ${AI_PROVIDER} para gawing text ang boses at mabuo ang sagot. ${AI_PROVIDER_USE.tl} Hindi sine-save ng BaHAI mismo ang mga litrato, recording o usapan; binibilang lang nito kung ilang tanong mo bawat araw. Hindi nakikita ng assistant ang datos ng ibang boarder at wala itong mababagong record. Opsyonal ang paggamit nito, kaya huwag isama ang anumang ayaw mong makita ng AI provider.` },
  { h: 'Gaano katagal namin ito itinatago', p: 'Habang may account ka, para buo ang kasaysayan ng bayad para sa iyo at sa may-ari. Ang records ng mga umalis na boarder ay naka-archive, hindi binubura.' },
  { h: 'Ang mga karapatan mo', p: 'Puwede mong hilinging makita, itama o burahin ang datos mo, o tumutol sa paggamit nito. Kung sa tingin mo ay mali ang paghawak sa datos mo, puwede kang magreklamo sa National Privacy Commission (privacy.gov.ph).' },
];

/**
 * True when this signed-in user still has to agree to the current notice. The admin runs the app and is
 * responsible for the data under the notice, so the admin is never asked.
 */
export function needsPrivacyConsent(profile: { role?: string | null; privacy_version?: string | null } | null): boolean {
  if (profile?.role === 'admin') return false;
  return profile?.privacy_version !== PRIVACY_VERSION;
}

export function privacySections(lang: string): Section[] {
  return lang === 'tl' ? tl : en;
}

// Lets the privacy screen tell the root layout that the user agreed, without a reload.
const listeners = new Set<() => void>();
export function onPrivacyAccepted(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
export function markPrivacyAccepted() { listeners.forEach(cb => cb()); }
