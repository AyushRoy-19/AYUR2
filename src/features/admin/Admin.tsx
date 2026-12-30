import { useEffect, useState } from 'react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import { supabase } from '../../lib/supabase'

export default function Admin() {
  const [rows, setRows] = useState<Record<string, any>[]>([]), [msg, setMsg] = useState('')
  const load = () => supabase.from('pharmacy_applications').select('*').eq('status', 'pending').then(r => { setRows(r.data ?? []); if (r.error) setMsg(r.error.message) })
  useEffect(() => { load() }, [])
  const open = async (path: string) => { const { data, error } = await supabase.storage.from('licences').createSignedUrl(path, 60); if (error) setMsg(error.message); else location.assign(data.signedUrl) }
  const review = async (p_owner: string, p_approve: boolean) => {
    const p_note = p_approve ? '' : prompt('Reason for rejection')
    if (p_note === null) return
    const { error } = await supabase.rpc('review_application', { p_owner, p_approve, p_note }); setMsg(error?.message ?? 'Saved.'); load()
  }
  return <div className="space-y-4"><h1 className="text-3xl font-extrabold">Pharmacy applications</h1><p role="status">{msg}</p>{!rows.length && <p>No pending applications.</p>}
    {rows.map(r => <article key={r.owner_id} className="card space-y-3">
      <dl className="grid gap-1 text-sm md:grid-cols-2">{Object.entries(r).filter(([k]) => !['owner_id', 'document_path', 'status', 'review_note'].includes(k)).map(([k, v]) => <div key={k}><dt className="inline font-semibold">{k.replace(/_/g, ' ')}: </dt><dd className="inline">{String(v ?? '')}</dd></div>)}</dl>
      <div className="flex flex-wrap gap-3">
        <ArrowFillButton variant="outline" onClick={() => open(r.document_path)}>View licence</ArrowFillButton>
        <ArrowFillButton onClick={() => review(r.owner_id, true)}>Approve</ArrowFillButton>
        <ArrowFillButton variant="outline" onClick={() => review(r.owner_id, false)}>Reject</ArrowFillButton>
      </div>
    </article>)}</div>
}
