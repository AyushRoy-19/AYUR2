import { Cross, MapPin } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import type { Listing } from './types'
function freshness(t: string | null): [string, string] {
  const m = t ? (Date.now() - +new Date(t)) / 60000 : Infinity
  return m < 15 ? ['Recently checked', 'bg-emerald-100 text-emerald-800'] : m < 60 ? ['Checked within the hour', 'bg-emerald-100 text-emerald-800']
    : m < 360 ? ['May have changed', 'bg-amber-100 text-amber-800'] : ['Call to confirm', 'bg-red-100 text-red-800']
}
export default function PharmacyCard({ listing: l, packs, busy, onReserve, demo = false }: { listing: Listing; packs: number; busy: boolean; onReserve: () => void; demo?: boolean }) {
  const [label, tone] = demo ? ['Simulated stock', 'bg-emerald-100 text-emerald-800'] : freshness(l.checked_at)
  return <article className="card flex flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="how-icon"><Cross size={20} aria-hidden /></span>
      <span className={`badge ${tone}`}>{label}</span>
    </div>
    <div>
      <h3 className="text-xl font-extrabold">{l.name}</h3>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-navy/75"><MapPin size={15} className="shrink-0 text-teal" aria-hidden />{l.address}, {(l.distance_m / 1000).toFixed(1)} km away</p>
    </div>
    <div className="mt-auto flex flex-wrap items-end justify-between gap-1 border-t border-navy/10 pt-4"><p><b className="text-2xl">₹{l.price}</b> <span className="text-sm text-navy/75">per pack</span></p><p className="listing-stock">{l.available} packs available</p></div>
    {!demo && (l.reservable
      ? <ArrowFillButton disabled={busy} onClick={onReserve}>Reserve for ₹{(l.price * packs).toFixed(2)}</ArrowFillButton>
      : <p className="text-sm text-navy/60">Online reservations unavailable</p>)}
  </article>
}
