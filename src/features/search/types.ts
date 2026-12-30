export type Medicine = { id: string; name: string; strength: string; pack_size: string; prescription_required: boolean }
export type Listing = { inventory_id: string; name: string; address: string; distance_m: number; price: number; available: number; checked_at: string | null; reservable?: boolean }
