import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import * as api from '../services/api'
import PharmacyCard from '../components/PharmacyCard'
import type { Listing, Medicine } from '../types'
import { useSession } from '../hooks/session'

const AREAS: Record<string, [number, number]> = { Baguiati: [22.613, 88.427], 'Salt Lake': [22.586, 88.417], 'New Town': [22.592, 88.465], 'Dum Dum': [22.622, 88.415] }
export default function Search() {
  const session = useSession(), go = useNavigate(), [url, setUrl] = useSearchParams()
  const area = AREAS[url.get('area') ?? ''] ? url.get('area')! : 'Baguiati', radius = +(url.get('radius') ?? 5000), sort = url.get('sort') ?? 'distance'
  const [meds, setMeds] = useState<Medicine[]>([]), [med, setMed] = useState(sessionStorage.med ?? ''), [packs, setPacks] = useState(+(sessionStorage.packs ?? 1))
  const [rows, setRows] = useState<Listing[]>(), [here, setHere] = useState<[number, number]>(), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const ids = useRef<Record<string, string>>({})
  const param = (k: string, v: string) => { url.set(k, v); setUrl(url, { replace: true }) }
  useEffect(() => { api.getMedicines().then(setMeds).catch(e => setMsg(e.message)) }, [])

  async function search() {
    if (!med) return
    sessionStorage.med = med; sessionStorage.packs = packs
    const [p_lat, p_lng] = here ?? AREAS[area]
    try { setRows(await api.nearby(med, here ?? AREAS[area], radius, packs)); setMsg('') }
    catch (e) { setMsg((e as Error).message) }
  }
  useEffect(() => { search() }, [med, packs, area, radius, here])

  async function reserve(r: Listing) {
    if (!session) return go('/login', { state: { from: '/?' + url } })
    setBusy(true)
    const key = r.inventory_id + packs
    try { await api.createReservation(r.inventory_id, packs, (ids.current[key] ??= crypto.randomUUID()), r.price) }
    catch (e) { await search(); return setMsg((e as Error).message) }
    finally { setBusy(false) }
    sessionStorage.clear(); go('/reservations')
  }
  const sorted = [...(rows ?? [])].sort((a, b) => sort === 'price' ? a.price - b.price : sort === 'fresh' ? +new Date(b.checked_at ?? 0) - +new Date(a.checked_at ?? 0) : a.distance_m - b.distance_m)

  return <div className="space-y-5">
    <section className="rounded-3xl bg-gradient-to-br from-navy to-teal p-6 text-white md:p-10">
    <h1 className="max-w-xl text-4xl font-extrabold md:text-5xl">Know it’s set aside before you travel.</h1>
    <p className="mt-3 mb-6 max-w-lg text-white/80">Check nearby stock, reserve your packs and collect with a pickup code.</p>
    <div className="card grid gap-3 text-navy md:grid-cols-4">
      <label className="field">Medicine<select className="input" value={med} onChange={e => setMed(e.target.value)}><option value="">Choose</option>
        {meds.map(m => <option key={m.id} value={m.id}>{m.name} {m.strength}, {m.pack_size}</option>)}</select></label>
      <label className="field">Area<select className="input" value={area} onChange={e => { setHere(undefined); param('area', e.target.value) }}>{Object.keys(AREAS).map(a => <option key={a}>{a}</option>)}</select></label>
      <label className="field">Packs<input type="number" min={1} max={10} className="input" value={packs} onChange={e => setPacks(Math.min(10, Math.max(1, +e.target.value || 1)))} /></label>
      <label className="field">Sort by<select className="input" value={sort} onChange={e => param('sort', e.target.value)}><option value="distance">Distance</option><option value="price">Price</option><option value="fresh">Last stock check</option></select></label>
    </div></section>
    <button className="btn-ghost" onClick={() => navigator.geolocation.getCurrentPosition(p => setHere([p.coords.latitude, p.coords.longitude]), () => setMsg('Location unavailable. Choose an area.'))}>{here ? 'Using your location' : 'Use my location'}</button>
    <p role="status">{msg}</p>
    {med && rows?.length === 0 && <p>No pharmacy has enough stock within {radius / 1000} km. {radius < 10000 && <button className="btn-ghost" onClick={() => param('radius', '10000')}>Search within 10 km</button>}</p>}
    <div className="grid gap-4 md:grid-cols-2">{sorted.map(r => <PharmacyCard key={r.inventory_id} listing={r} packs={packs} busy={busy} onReserve={() => reserve(r)} />)}</div>
  </div>
}
