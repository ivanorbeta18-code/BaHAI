import { supabase } from './supabase';

export type HouseRow = { id: string; name: string };

// RLS returns only the signed-in landlord's own boarding houses (admin sees all).
export async function myHouses(): Promise<HouseRow[]> {
  const { data } = await supabase.from('boarding_houses').select('id, name').order('name');
  return (data ?? []) as HouseRow[];
}
