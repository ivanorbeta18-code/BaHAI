import { supabase } from './supabase';

// Asks the backend to push the boarder right after a correction. Never blocks or fails the save.
export async function notifyAmendment(paymentId: string) {
  try {
    const base = process.env.EXPO_PUBLIC_API_URL;
    if (!base) return;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch(`${base}/api/notify/amendment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ paymentId }),
    });
  } catch { /* the daily cron will still send it */ }
}