import { useEffect, useState } from 'react'
import { getStock, myShop, saveStock } from './api'
import InventoryTable from './InventoryTable'
import StoreSettings from './StoreSettings'
import Register from './Register'
import { useSession } from '../auth/session'
import Reservations from '../reservations/Reservations'
import { safeErrorMessage } from '../../lib/supabase'
import type { Stock } from './types'

export default function Dashboard() {
  const uid = useSession()!.user.id
  const [shop, setShop] = useState<{ id: string; name: string; is_verified: boolean } | null>(), [rows, setRows] = useState<Stock[]>([]), [msg, setMsg] = useState('')
  const fail = (e: Error) => setMsg(safeErrorMessage(e, 'Could not save changes. Please try again.'))
  useEffect(() => { myShop(uid).then(s => { setShop(s); if (s?.is_verified) return getStock(s.id).then(setRows) }).catch(fail) }, [uid])
  if (shop === undefined) return <p role="status">{msg || 'Loading…'}</p>
  if (!shop) return <Register />
  if (!shop.is_verified) return <p className="card" role="alert">Your pharmacy account is currently suspended or pending verification.</p>
  const save = (m: string, q: number, p: number) => saveStock(m, q, p).then(() => { setMsg('Count saved.'); return getStock(shop.id).then(setRows) }).catch(fail)
  return <div className="space-y-8"><h1 className="text-3xl font-extrabold">{shop.name}</h1><Reservations staff />
    <section className="space-y-4"><h2 className="text-2xl font-bold">Inventory</h2><p role="status">{msg}</p><InventoryTable rows={rows} onSave={save} /><StoreSettings shopId={shop.id} onAdd={save} /></section></div>
}
