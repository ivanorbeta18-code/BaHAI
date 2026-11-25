// Today's date in the Philippines (UTC+8) as YYYY-MM-DD, whatever the phone's timezone.
export const manilaToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
