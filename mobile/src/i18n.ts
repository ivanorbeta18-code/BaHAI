import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getLocales } from 'expo-localization';

// English: screens pass their own English default to t(), so only the older keys are listed here.
const en = { youOwe:'You owe', dueOn:'Due {{date}}', recent:'Recent receipts', paid:'Paid', confirm:'Confirm payment',
  autoConfirm:'Confirms by itself in 5 days if you take no action.', changed:'Amount changed', before:'Before', now:'Now',
  askLandlord:'Ask landlord', looksRight:'Looks right', total:'Total' };

// Tagalog. Nested objects match i18next's default "." key separator (t('auth.signIn') -> tl.auth.signIn).
// {{email}}, {{amt}} and {{date}} are filled in by the app: keep them exactly as written.
const tl = {
  // Original keys, wording unchanged
  youOwe:'Utang mo', dueOn:'Hanggang {{date}}', recent:'Mga huling resibo', paid:'Bayad na', confirm:'Kumpirmahin ang bayad',
  autoConfirm:'Awtomatikong makukumpirma sa loob ng 5 araw kung walang gagawin.', changed:'Nagbago ang halaga', before:'Dati', now:'Ngayon',
  askLandlord:'Tanungin ang may-ari', looksRight:'Tama ito', total:'Kabuuan',

  // Shared
  logout: 'Mag-log out',
  cancel: 'Kanselahin',
  on: 'Naka-on',
  off: 'Naka-off',

  auth: {
    back: 'Bumalik',
    signIn: 'Mag-log in',
    signInBody: 'Welcome back sa BaHAI.',
    signUp: 'Gumawa ng account',
    signUpBody: 'Magpapadala kami ng 6-digit na code sa email mo para makumpirma ito.',
    fullName: 'Buong pangalan',
    email: 'Email',
    password: 'Password',
    fillAll: 'Pakipunan ang lahat ng patlang.',
    pwShort: 'Dapat hindi bababa sa 8 character ang password.',
    badLogin: 'Mali ang email o password.',
    noAccount: 'Wala pang account? Mag-sign up',
    haveAccount: 'May account ka na? Mag-log in',
    verifyTitle: 'Ilagay ang code',
    verifyBody: 'Nagpadala kami ng 6-digit na code sa {{email}}.',
    code: 'Code',
    codeLen: 'Ilagay ang 6-digit na code.',
    codeBad: 'Mali o expired na ang code.',
    verify: 'Kumpirmahin',
    resend: 'Magpadala ulit ng code',
    resent: 'May bagong code na ipinadala.',
    iam: 'Ako ay',
    landlordOpt: 'May-ari ng boarding house',
    landlordNote: 'Susuriin ng admin ang account ng may-ari at ihahanda ang boarding house mo.',
  },

  join: {
    title: 'Sumali sa boarding house',
    body: 'Hingin sa may-ari ang invite code.',
    code: 'Invite code',
    enter: 'Ilagay ang invite code.',
    bad: 'Mali, nagamit na, o expired na ang code.',
    submit: 'Sumali',
    another: 'Sumali sa isa pang boarding house',
  },

  invite: {
    title: 'Mag-imbita ng boarder',
    fee: 'Buwanang upa (₱)',
    feeBad: 'Ilagay ang buwanang upa.',
    moveIn: 'Petsa ng paglipat (YYYY-MM-DD)',
    code: 'Code (isang beses lang ipapakita)',
    create: 'Gumawa ng code',
    noHouse: 'Wala pang boarding house. Magtanong sa admin.',
    dateBad: 'Gamitin ang format ng petsa na YYYY-MM-DD.',
    share: 'Ibahagi ang code',
    copy: 'Kopyahin ang code',
    shareMsg: 'Sumali sa {{house}} sa BaHAI gamit ang invite code na ito: {{code}}',
  },

  house: {
    pick: 'Boarding house',
  },

  role: { admin: 'Admin', landlord: 'May-ari', boarder: 'Boarder' },

  admin: {
    title: 'Admin',
    users: 'Mga user at tungkulin',
    usersNote: 'Gawing may-ari ang isang user, saka gumawa ng boarding house niya.',
    search: 'Hanapin ang pangalan o email',
    wantsLandlord: 'Gustong maging may-ari',
    makeLandlord: 'Gawing may-ari',
    makeBoarder: 'Gawing boarder',
    hasHouses: 'May boarding house pa ang may-aring ito. Ilipat muna ang bahay.',
    houses: 'Mga boarding house',
    noHouses: 'Wala pang boarding house.',
    newHouse: 'Gumawa ng boarding house',
    noLandlords: 'Gawin munang may-ari ang isang user.',
    houseName: 'Ilagay ang pangalan ng boarding house.',
    houseNameLabel: 'Pangalan ng boarding house',
    houseMade: 'Nagawa na ang boarding house. Puwede nang mag-imbita ng boarder ang may-ari.',
    create: 'Gumawa',
    archive: 'Mga hiling na makita ang archive',
    archiveNote: 'Kapag pinayagan, mababasa ng may-ari ang record ng isang dating boarder sa loob ng 30 araw. Hindi niya ito mababago.',
    noRequests: 'Wala pang hiling.',
    requestedBy: 'Hiniling ni',
    grant: 'Payagan nang 30 araw',
    deny: 'Tanggihan',
    statUsers: 'Mga user',
    statLandlords: 'Mga may-ari',
    loadFail: 'Hindi ma-load. Subukan ulit.',
    saveFail: 'Hindi na-save. Subukan ulit.',
  },

  arch: {
    title: 'Mga dating boarder',
    note: 'Naka-archive ang record ng mga boarder na lumipat na. Humiling sa admin kung kailangan mo itong makita.',
    none: 'Walang dating boarder.',
    pending: 'Naghihintay sa admin',
    granted: 'Pinayagan',
    denied: 'Tinanggihan',
    expired: 'Tapos na ang pahintulot',
    hidden: 'Nakatago ang record',
    until: 'Hanggang',
    ask: 'Humiling na makita',
    reason: 'Bakit mo kailangan ang mga record na ito?',
    reasonReq: 'Sumulat ng maikling dahilan para sa admin.',
    send: 'Ipadala ang hiling',
    already: 'Nakahiling ka na. Hintayin ang admin.',
  },

  home: {
    boarders: 'Mga boarder',
    noBoarders: 'Wala pang boarder. Gumawa ng invite code.',
    fee: 'Buwanang upa',
    moveIn: 'Petsa ng paglipat',
    monthly: 'Buwanang upa',
    myHouses: 'Aking mga boarding house',
    landlord: 'May-ari',
    noPayments: 'Wala pang naitalang bayad.',
    advance: 'Advance na bayad',
    owes: 'May utang',
    paidUp: 'Bayad na lahat',
    past: 'Dating mga boarding house',
    movedOut: 'Lumipat noong',
    paidCount: 'Bayad',
    landlordWait: 'Naghihintay sa admin ang account mo bilang may-ari. Puwede mo munang gamitin ang BaHAI bilang boarder.',
    unpaidCount: 'Hindi pa bayad',
  },

  record: {
    title: 'Magtala ng bayad',
    rent: 'Buwanang upa',
    item: 'Item',
    amount: 'Halaga (₱)',
    add: '+ Magdagdag ng item',
    total: 'Kabuuan',
    save: 'I-save at ipakita ang resibo',
    badItem: 'Dapat may pangalan at halagang higit sa zero ang bawat item.',
    partial: 'Hindi tumatanggap ng hating bayad ang boarding house na ito.',
    advance: 'Hindi tumatanggap ng advance na bayad ang boarding house na ito.',
    fail: 'Hindi naitala ang bayad. Subukan ulit.',
  },

  receipt: {
    wrong: 'Kung mukhang mali ito, magtanong muna sa may-ari bago kumpirmahin.',
    confirmed: 'Kinumpirma na ng boarder.',
    waiting: 'Naghihintay ng kumpirmasyon ng boarder.',
    history: 'Kasaysayan ng mga pagtama',
  },

  amend: {
    title: 'Itama ang bayad na ito',
    note: 'Mananatili sa kasaysayan ang dating halaga at hihilingin sa boarder na kumpirmahin ang bago.',
    noChange: 'Pareho pa rin ang kabuuan. Baguhin ang isang halaga para makagawa ng pagtama.',
    save: 'I-save ang pagtama',
    fail: 'Hindi na-save ang pagtama. Subukan ulit.',
  },

  amen: {
    title: 'Mga setting ng upa',
    mode: 'Paano sinisingil ang upa?',
    bundled: 'Isang takdang upa (kasama na ang lahat)',
    itemized: 'Upa at hiwalay na mga amenity',
    partial: 'Hating bayad',
    advance: 'Advance na bayad',
    list: 'Mga amenity',
    ignored: 'Sinisingil lang ang mga amenity kapag ang napiling paraan ay "Upa at hiwalay na mga amenity".',
    none: 'Wala pang amenity.',
    remove: 'Alisin ang',
    name: 'Amenity (hal. Wi-Fi)',
    price: 'Buwanang presyo (₱)',
    add: 'Magdagdag ng amenity',
    nameReq: 'Ilagay ang pangalan ng amenity.',
    priceBad: 'Ilagay ang buwanang presyo.',
    saveFail: 'Hindi na-save. Subukan ulit.',
    note: 'Sisingilin ang bagong amenity simula ngayong buwan. Kapag inalis ito, titigil ang susunod na singil; mananatili ang mga nakaraang singil.',
  },

  moveout: {
    action: 'Paalisin',
    title: 'Paalisin ang boarder na ito?',
    body: 'Ia-archive ang mga record niya at hindi mo na makikita ang mga ito. Makikita pa rin niya ang sarili niyang mga record.',
    owes: 'May utang pa ang boarder na ito na {{amt}}.',
    confirm: 'Paalisin',
  },

  notes: {
    title: 'Mga tanong tungkol sa bayad na ito',
    none: 'Wala pang mensahe. Kung mukhang mali ang halaga, sumulat sa may-ari dito.',
    write: 'Ang mensahe mo',
    send: 'Ipadala',
    empty: 'Isulat muna ang mensahe mo.',
    fail: 'Hindi naipadala. Subukan ulit.',
    you: 'Ikaw',
    landlord: 'May-ari',
    boarder: 'Boarder',
    question: 'Tanungin ang halagang ito',
    open: 'Mga mensahe',
    readOnly: 'Umalis na ang boarder na ito, kaya basa na lang ang mga mensaheng ito.',
  },

  privacy: {
    title: 'Paunawa sa privacy',
    askBody: 'Basahin kung paano ginagamit ng BaHAI ang personal na datos mo. Kailangan mong pumayag para magamit pa ang app.',
    contact: 'Kontak tungkol sa datos mo',
    version: 'Bersyon',
    agree: 'Pumapayag ako',
    decline: 'Hindi ako pumapayag, mag-log out',
    fail: 'Hindi na-save. Tingnan ang koneksyon at subukan ulit.',
    mustAgree: 'Pumayag muna sa paunawa sa privacy para makagawa ng account.',
    agreeLine: 'Nabasa ko at pumapayag ako sa paunawa sa privacy.',
    read: 'Basahin ang paunawa sa privacy',
  },
};

i18n.use(initReactI18next).init({ resources:{ en:{translation:en}, tl:{translation:tl} },
  lng: getLocales()[0]?.languageCode === 'tl' ? 'tl' : 'en', fallbackLng:'en', interpolation:{escapeValue:false} });
export default i18n;