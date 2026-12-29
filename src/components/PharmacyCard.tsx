import type { Listing } from '../types'
function freshness(t: string | null): [string, string] {
  const m = t ? (Date.now() - +new Date(t)) / 60000 : Infinity
  return m < 15 ? ['Recently checked', 'bg-emerald-100 text-emerald-800'] : m < 60 ? ['Checked within the hour', 'bg-emerald-100 text-emerald-800']
    : m < 360 ? ['May have changed', 'bg-amber-100 text-amber-800'] : ['Call to confirm', 'bg-red-100 text-red-800']
}
export default function PharmacyCard({ listing: l, packs, busy, onReserve }: { listing: Listing; packs: number; busy: boolean; onReserve: () => void }) {
  const [label, tone] = freshness(l.checked_at)
  return <article className="card flex flex-col gap-4">
    <div><span className={`badge ${tone}`}>{label}</span><h2 className="mt-3 text-xl font-bold">{l.name}</h2><p className="text-sm text-navy/60">{l.address}, {(l.distance_m / 1000).toFixed(1)} km away</p></div>
    <div className="flex items-end justify-between border-t border-navy/10 pt-4"><p><b className="text-2xl">₹{l.price}</b> <span className="text-sm text-navy/60">per pack</span></p><p className="text-sm font-medium text-teal">{l.available} packs available</p></div>
    <button className="btn" disabled={busy} onClick={onReserve}>Reserve for ₹{(l.price * packs).toFixed(2)}</button>
  </article>
}
