import { useCallback, useEffect, useState } from 'react'
import { safeErrorMessage } from '../../lib/supabase'
import { actOnReservation, listReservations } from './api'
import ReservationCard from './ReservationCard'
import type { Action, Reservation } from './types'

export default function Reservations({ staff = false }) {
  const [rows, setRows] = useState<Reservation[]>(), [msg, setMsg] = useState('')
  const load = useCallback(() => listReservations(staff).then(setRows).catch(() => setMsg('Could not refresh. Results may be old.')), [staff])
  useEffect(() => {
    load(); const t = setInterval(load, 10000); addEventListener('focus', load)
    return () => { clearInterval(t); removeEventListener('focus', load) }
  }, [load])
  async function act(id: string, a: Action, code?: string) {
    try { const res = await actOnReservation(id, a, code); setMsg(res === 'ok' ? '' : res) } catch (e) { setMsg(safeErrorMessage(e, 'Could not update this reservation.')) }
    load()
  }
  return <section className="space-y-4">
    <h2 className="text-2xl font-bold">{staff ? 'Requests' : 'My reservations'}</h2><p role="status">{msg}</p>
    {!rows ? <p>Loading…</p> : !rows.length && <p className="card text-navy/60">{staff ? 'New requests from customers appear here.' : 'No holds yet. Search for a medicine to reserve one.'}</p>}
    <div className="grid gap-4 md:grid-cols-2">{rows?.map(r => <ReservationCard key={r.id} r={r} staff={staff} onAct={(a, c) => act(r.id, a, c)} />)}</div>
  </section>
}
