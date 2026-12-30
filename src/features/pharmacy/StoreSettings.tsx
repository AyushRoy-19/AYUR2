import { useEffect, useState } from 'react'
import { safeErrorMessage, supabase } from '../../lib/supabase'
import LocationPicker, { type Point } from '../../components/LocationPicker'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import type { Medicine } from '../search/types'

export default function StoreSettings({ shopId, onAdd }: { shopId: string; onAdd: (m: string, q: number, p: number) => void }) {
  const [shop, setShop] = useState<any>(), [meds, setMeds] = useState<Medicine[]>([]), [at, setAt] = useState<Point | null>(null), [msg, setMsg] = useState(''), [saving, setSaving] = useState(false)
  useEffect(() => {
    supabase.from('pharmacies').select('phone,address,opening_time,closing_time').eq('id', shopId).single().then(r => setShop(r.data))
    supabase.from('medicines').select('id,name,strength,pack_size,prescription_required').order('name').limit(500).then(r => setMeds(r.data ?? []))
  }, [shopId])
  return <>
    <form className="card grid items-end gap-3 md:grid-cols-[2fr_1fr_1fr_auto]" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd(String(f.get('m')), Number(f.get('q')), Number(f.get('p'))) }}>
      <label className="field">Add or update medicine<select name="m" required className="input"><option value="">Choose</option>{meds.map(m => <option key={m.id} value={m.id}>{m.name} {m.strength}</option>)}</select></label>
      <label className="field">Packs<input name="q" type="number" min={0} max={100000} required className="input" /></label><label className="field">Price ₹<input name="p" type="number" min={0} max={1000000} step="0.01" required className="input" /></label><ArrowFillButton type="submit">Save medicine</ArrowFillButton>
    </form>
    {shop && <form className="card space-y-3" onSubmit={async e => {
      e.preventDefault()
      if (saving) return
      setSaving(true)
      try {
        const f = new FormData(e.currentTarget)
        const { error } = await supabase.rpc('update_my_pharmacy', { p_phone: String(f.get('phone') ?? '').trim(), p_address: String(f.get('address') ?? '').trim(), p_open: f.get('open'), p_close: f.get('close'), p_lat: at?.lat ?? null, p_lng: at?.lng ?? null })
        setMsg(error ? safeErrorMessage(error, 'Could not save store details.') : 'Store details saved.')
      } finally {
        setSaving(false)
      }
    }}>
      <h2 className="text-2xl font-bold">Store details</h2>
      <div className="grid gap-3 md:grid-cols-2">{[['phone', 'Phone', 'tel', shop.phone, 24], ['address', 'Address', 'text', shop.address, 300], ['open', 'Opens', 'time', shop.opening_time, undefined], ['close', 'Closes', 'time', shop.closing_time, undefined]].map(([n, l, t, v, max]) => <label key={n} className="field">{l}<input name={n} type={t} defaultValue={v ?? ''} maxLength={max as number | undefined} required className="input" /></label>)}</div>
      <LocationPicker value={at} onChange={setAt} /><p role="status">{msg}</p><ArrowFillButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save details'}</ArrowFillButton>
    </form>}
  </>
}
