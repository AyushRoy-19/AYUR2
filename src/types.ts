export type Medicine = { id: string; name: string; strength: string; pack_size: string; prescription_required: boolean }
export type Listing = { inventory_id: string; name: string; address: string; distance_m: number; price: number; available: number; checked_at: string | null }
export type Status = 'pending' | 'confirmed' | 'completed' | 'rejected' | 'cancelled' | 'expired'
export type Reservation = { id: string; status: Status; total: number; expires_at: string; medicine: string; packs: number; prescription: boolean; who: string; code: string | null }
export type Stock = { id: string; medicine_id: string; quantity: number; reserved_quantity: number; price: number; updated_at: string; medicines: { name: string; strength: string } }
export type Action = 'accept' | 'reject' | 'cancel' | 'complete'
