import { runQuery, supabase } from '../../lib/supabase'
import type { Action, Reservation } from './types'

export const createReservation = (p_inventory: string, p_packs: number, p_request: string, p_price: number) =>
  runQuery<string>(supabase.rpc('create_reservation', { p_inventory, p_packs, p_request, p_price }))

export const listReservations = (p_staff: boolean) =>
  runQuery<Reservation[]>(supabase.rpc('list_reservations', { p_staff }))

export const actOnReservation = (p_id: string, p_action: Action, p_code?: string) =>
  runQuery<string>(supabase.rpc('act_on_reservation', { p_id, p_action, p_code }))
