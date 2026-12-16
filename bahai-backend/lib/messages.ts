type Lang = 'en' | 'tl';
const peso = (c: number) =>
  '₱' + (c / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const reminderText = (lang: Lang, kind: 'before' | 'on', house: string) =>
  lang === 'tl'
    ? kind === 'before'
      ? { title: 'Bukas na ang bayad sa upa', body: `Bukas ang due ng upa mo sa ${house}.` }
      : { title: 'Ngayon ang bayad sa upa', body: `Ngayon ang due ng upa mo sa ${house}.` }
    : kind === 'before'
      ? { title: 'Rent is due tomorrow', body: `Your rent at ${house} is due tomorrow.` }
      : { title: 'Rent is due today', body: `Your rent at ${house} is due today.` };

export const amendmentText = (lang: Lang, oldC: number, newC: number) =>
  lang === 'tl'
    ? { title: 'Nabago ang halaga ng bayad', body: `Itinama ang bayad mula ${peso(oldC)} patungong ${peso(newC)}. Pakisuri ito.` }
    : { title: 'A payment amount was changed', body: `A payment was corrected from ${peso(oldC)} to ${peso(newC)}. Please check it.` };

// A landlord recorded a payment; the boarder confirms it or questions it.
export const paymentText = (lang: Lang, amountC: number, house: string) =>
  lang === 'tl'
    ? { title: 'Naitala ang bayad mo', body: `Itinala ng landlord ang bayad na ${peso(amountC)}${house ? ` sa ${house}` : ''}. Kumpirmahin ito, o itanong kung may mali.` }
    : { title: 'Your payment was recorded', body: `Your landlord recorded a payment of ${peso(amountC)}${house ? ` at ${house}` : ''}. Confirm it, or question it if it looks wrong.` };

// New chat message. House chat: "Ana · Casa Verde"; private chat: "Ana (private)". Body cut to 80 characters.
export const messageText = (lang: Lang, sender: string, house: string, body: string, isPrivate: boolean) => {
  const text = body.trim();
  return {
    title: isPrivate ? `${sender} (${lang === 'tl' ? 'pribado' : 'private'})` : `${sender} · ${house}`,
    body: text.length > 80 ? text.slice(0, 80) + '…' : text,
  };
};
