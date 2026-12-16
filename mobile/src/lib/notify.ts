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

// Asks the backend to push the other people in the chat. Never blocks or fails the send.
export async function notifyMessage(messageId: string) {
  try {
    const base = process.env.EXPO_PUBLIC_API_URL;
    if (!base) return;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch(`${base}/api/notify/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ messageId }),
    });
  } catch { /* the message is saved; only the alert is skipped */ }
}

// Asks the backend to tell the boarder a new receipt is waiting for them. Never blocks or fails the save.
export async function notifyPayment(paymentId: string) {
  try {
    const base = process.env.EXPO_PUBLIC_API_URL;
    if (!base) return;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch(`${base}/api/notify/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ paymentId }),
    });
  } catch { /* the payment is saved; only the alert is skipped */ }
}
