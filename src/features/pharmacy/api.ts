import { runQuery, supabase } from '../../lib/supabase'
import type { Stock } from './types'

export const myShop = (uid: string) =>
  runQuery<{ id: string; name: string } | null>(supabase.from('pharmacies').select('id,name').eq('owner_id', uid).maybeSingle())

export const getStock = (shop: string) =>
  runQuery<Stock[]>(supabase.from('inventory').select('*, medicines(name,strength)').eq('pharmacy_id', shop).order('medicine_id'))

export const saveStock = (p_medicine: string, p_quantity: number, p_price: number) =>
  runQuery<null>(supabase.rpc('update_inventory', { p_medicine, p_quantity, p_price }))
