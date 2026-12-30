export type Status = 'pending' | 'confirmed' | 'completed' | 'rejected' | 'cancelled' | 'expired'
export type Reservation = { id: string; status: Status; total: number; expires_at: string; medicine: string; packs: number; prescription: boolean; who: string; code: string | null }
export type Action = 'accept' | 'reject' | 'cancel' | 'complete'
