import { runQuery, supabase } from '../../lib/supabase'
import type { Listing, Medicine } from './types'

export const getMedicines = () =>
  runQuery<Medicine[]>(supabase.from('medicines').select('id,name,strength,pack_size,prescription_required').order('name').limit(500))

export async function nearby(p_medicine: string, [p_lat, p_lng]: [number, number], p_radius: number, p_packs: number) {
  const listings = await runQuery<Listing[]>(supabase.rpc('nearby_pharmacies', { p_medicine, p_lat, p_lng, p_radius, p_packs }))
  // Older databases may still return ownerless demo inventory without the reservable flag.
  return listings.filter(listing => listing.reservable === true)
}
