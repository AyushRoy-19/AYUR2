import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import type { Action, Reservation, Status } from './types'
const TONE: Record<Status, [string, string]> = { pending: ['Waiting for pharmacy confirmation', 'bg-amber-100 text-amber-800'], confirmed: ['Confirmed', 'bg-emerald-100 text-emerald-800'],
  completed: ['Collected', 'bg-mint/30 text-teal'], rejected: ['Rejected', 'bg-red-100 text-red-800'], cancelled: ['Cancelled', 'bg-navy/10'], expired: ['Expired', 'bg-navy/10'] }
export default function ReservationCard({ r, staff, onAct }: { r: Reservation; staff: boolean; onAct: (a: Action, code?: string) => void }) {
  const live = r.status === 'pending' || r.status === 'confirmed'
  return <article className="card space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className={`badge ${TONE[r.status][1]}`}>{TONE[r.status][0]}</span>{live && <span className="text-sm text-navy/60">Until {new Date(r.expires_at).toLocaleTimeString()}</span>}</div>
    <div><h3 className="text-lg font-bold">{r.medicine}</h3><p className="text-sm text-navy/60">{r.packs} packs, ₹{r.total}, {r.who}</p></div>
    {r.prescription && <p className="text-sm">Prescription needed at pickup.</p>}
    {r.code && <div className="rounded-xl border-2 border-dashed border-mint bg-mint/10 p-3 text-center"><p className="text-sm">Pickup code</p><p className="text-3xl font-extrabold tracking-[.3em] text-teal">{r.code}</p></div>}
    {!staff && live && <ArrowFillButton variant="outline" onClick={() => onAct('cancel')}>Cancel hold</ArrowFillButton>}
    {staff && r.status === 'pending' && <div className="flex flex-wrap gap-3"><ArrowFillButton onClick={() => onAct('accept')}>Accept</ArrowFillButton><ArrowFillButton variant="outline" onClick={() => onAct('reject')}>Reject</ArrowFillButton></div>}
    {staff && r.status === 'confirmed' && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); onAct('complete', String(new FormData(e.currentTarget).get('code'))) }}>
      <label className="field min-w-28 grow">Pickup code<input name="code" inputMode="numeric" required maxLength={6} className="input" /></label><ArrowFillButton type="submit">Confirm pickup</ArrowFillButton></form>}
  </article>
}
