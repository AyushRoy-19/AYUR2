import { useEffect, useState } from 'react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import { safeErrorMessage, supabase } from '../../lib/supabase'

export default function Admin() {
  const [rows, setRows] = useState<Record<string, any>[]>([]), [msg, setMsg] = useState(''), [busy, setBusy] = useState<string | null>(null)
  const load = () => supabase.from('pharmacy_applications').select('owner_id,store_name,owner_name,phone,address,licence_20,licence_21,licence_valid_until,gstin,pharmacist_name,pharmacist_reg,lat,lng,document_path').eq('status', 'pending').limit(50).then(r => { setRows(r.data ?? []); if (r.error) setMsg(safeErrorMessage(r.error, 'Could not load applications.')) })
  useEffect(() => { load() }, [])
  const open = async (ownerId: string, path: string) => {
    if (busy) return
    setBusy(ownerId)
    try {
      await supabase.rpc('log_licence_view', { p_owner: ownerId })
      const { data, error } = await supabase.storage.from('licences').createSignedUrl(path, 60)
      if (error) { setMsg(safeErrorMessage(error, 'Could not open licence document.')); return }
      const target = new URL(data.signedUrl), expected = new URL(import.meta.env.VITE_SUPABASE_URL)
      if (target.origin !== expected.origin || target.protocol !== expected.protocol) throw new Error('Unexpected URL')
      window.open(target.href, '_blank', 'noopener,noreferrer')
    } catch {
      setMsg('Could not open licence URL safely.')
    } finally {
      setBusy(null)
    }
  }
  const review = async (p_owner: string, p_approve: boolean) => {
    if (busy) return
    const p_note = p_approve ? '' : prompt('Reason for rejection (max 500 characters)')
    if (p_note === null) return
    if (p_note.length > 500) { setMsg('Review note must be 500 characters or fewer'); return }
    setBusy(p_owner)
    try {
      const { error } = await supabase.rpc('review_application', { p_owner, p_approve, p_note })
      setMsg(error ? safeErrorMessage(error, 'Could not save decision.') : 'Saved.')
      load()
    } finally {
      setBusy(null)
    }
  }
  return <div className="space-y-4"><h1 className="text-3xl font-extrabold">Pharmacy applications</h1><p role="status">{msg}</p>{!rows.length && <p>No pending applications.</p>}
    {rows.map(r => <article key={r.owner_id} className="card space-y-3">
      <dl className="grid gap-1 text-sm md:grid-cols-2">{Object.entries(r).filter(([k]) => !['owner_id', 'document_path', 'status', 'review_note'].includes(k)).map(([k, v]) => <div key={k}><dt className="inline font-semibold">{k.replace(/_/g, ' ')}: </dt><dd className="inline">{String(v ?? '')}</dd></div>)}</dl>
      <div className="flex flex-wrap gap-3">
        <ArrowFillButton variant="outline" disabled={busy === r.owner_id} onClick={() => open(r.owner_id, r.document_path)}>View licence</ArrowFillButton>
        <ArrowFillButton disabled={busy === r.owner_id} onClick={() => review(r.owner_id, true)}>Approve</ArrowFillButton>
        <ArrowFillButton variant="outline" disabled={busy === r.owner_id} onClick={() => review(r.owner_id, false)}>Reject</ArrowFillButton>
      </div>
    </article>)}</div>
}
