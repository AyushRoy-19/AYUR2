import { useEffect, useState } from 'react'
import { getStock, myShop, saveStock } from './api'
import InventoryTable from './InventoryTable'
import StoreSettings from './StoreSettings'
import Register from './Register'
import { useSession } from '../auth/session'
import Reservations from '../reservations/Reservations'
import type { Stock } from './types'

export default function Dashboard() {
  const uid = useSession()!.user.id
  const [shop, setShop] = useState<{ id: string; name: string } | null>(), [rows, setRows] = useState<Stock[]>([]), [msg, setMsg] = useState('')
  const fail = (e: Error) => setMsg(e.message)
  useEffect(() => { myShop(uid).then(s => { setShop(s); if (s) return getStock(s.id).then(setRows) }).catch(fail) }, [uid])
  if (shop === undefined) return <p role="status">{msg || 'Loading…'}</p>
  if (!shop) return <Register />
  const save = (m: string, q: number, p: number) => saveStock(m, q, p).then(() => { setMsg('Count saved.'); return getStock(shop.id).then(setRows) }).catch(fail)
  return <div className="space-y-8"><h1 className="text-3xl font-extrabold">{shop.name}</h1><Reservations staff />
    <section className="space-y-4"><h2 className="text-2xl font-bold">Inventory</h2><p role="status">{msg}</p><InventoryTable rows={rows} onSave={save} /><StoreSettings shopId={shop.id} onAdd={save} /></section></div>
}
