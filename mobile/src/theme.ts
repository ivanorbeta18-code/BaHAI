export const colors = { paper:'#FFFFFF', surface:'#F5F6F7', ink:'#1F2933', muted:'#6B7580', line:'#E4E7EB',
  accent:'#2F6F5E', accentSoft:'#E6F0ED', warn:'#A8660D', warnSoft:'#FBF0DD', bad:'#B3392F', badSoft:'#FBE9E7' };
export const radius = 12;
export const tap = 48;
export const peso = (centavos: number) =>
  '₱' + (centavos / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
