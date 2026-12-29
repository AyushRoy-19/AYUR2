import { supabase } from '../lib/supabase'
import type { Action, Listing, Medicine, Reservation, Stock } from '../types'
async function run<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data as T
}
export const getMedicines = () => run<Medicine[]>(supabase.from('medicines').select('*').order('name'))
export const nearby = (p_medicine: string, [p_lat, p_lng]: [number, number], p_radius: number, p_packs: number) =>
  run<Listing[]>(supabase.rpc('nearby_pharmacies', { p_medicine, p_lat, p_lng, p_radius, p_packs }))
export const createReservation = (p_inventory: string, p_packs: number, p_request: string, p_price: number) =>
  run<string>(supabase.rpc('create_reservation', { p_inventory, p_packs, p_request, p_price }))
export const listReservations = (p_staff: boolean) => run<Reservation[]>(supabase.rpc('list_reservations', { p_staff }))
export const act = (p_id: string, p_action: Action, p_code?: string) => run<string>(supabase.rpc('act_on_reservation', { p_id, p_action, p_code }))
export const myShop = (uid: string) => run<{ id: string; name: string } | null>(supabase.from('pharmacies').select('id,name').eq('owner_id', uid).maybeSingle())
export const getStock = (shop: string) => run<Stock[]>(supabase.from('inventory').select('*, medicines(name,strength)').eq('pharmacy_id', shop).order('medicine_id'))
export const saveStock = (p_medicine: string, p_quantity: number, p_price: number) => run<null>(supabase.rpc('update_inventory', { p_medicine, p_quantity, p_price }))
