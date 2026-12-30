import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import type { Stock } from './types'
export default function InventoryTable({ rows, onSave }: { rows: Stock[]; onSave: (medicine: string, quantity: number, price: number) => void }) {
  return <div className="card divide-y divide-navy/10 !py-1">{rows.map(r => <form key={r.id + r.updated_at} className="grid items-end gap-3 py-4 md:grid-cols-[2fr_1fr_1fr_auto]"
    onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSave(r.medicine_id, Number(f.get('q')), Number(f.get('p'))) }}>
    <div><p className="font-semibold">{r.medicines.name} {r.medicines.strength}</p><p className="text-sm text-navy/60">{r.reserved_quantity} held</p>{r.quantity - r.reserved_quantity < 5 && <span className="badge bg-amber-100 text-amber-800">Low stock</span>}</div>
    <label className="field">Shelf count<input name="q" type="number" min={r.reserved_quantity} max={100000} defaultValue={r.quantity} className="input" /></label>
    <label className="field">Price ₹<input name="p" type="number" min={0} max={1000000} step="0.01" defaultValue={r.price} className="input" /></label>
    <ArrowFillButton type="submit">Save count</ArrowFillButton></form>)}</div>
}
