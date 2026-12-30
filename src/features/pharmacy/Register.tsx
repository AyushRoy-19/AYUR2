import { FormEvent, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useSession } from '../auth/session'
import LocationPicker, { type Point } from '../../components/LocationPicker'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'

const FIELDS = [['store_name', 'Store name'], ['owner_name', 'Owner’s full name'], ['phone', 'Phone', 'tel'], ['address', 'Store address'],
  ['licence_20', 'Retail drug licence no. (Form 20)'], ['licence_21', 'Retail drug licence no. (Form 21)'], ['licence_valid_until', 'Licence valid until', 'date'],
  ['gstin', 'GSTIN (optional)'], ['pharmacist_name', 'Registered pharmacist’s name'], ['pharmacist_reg', 'Pharmacist registration no.']]
const TERMS = ['I hold a valid drug sale licence for this store, and the details and documents given here are true.',
  'I will never stock or sell spurious, counterfeit, “first copy”, expired or unlicensed medicines.',
  'Selling spurious drugs (Drugs and Cosmetics Act, 1940, sections 17B and 27) can lead to imprisonment and fines. Ayur may suspend my store and report it to the drug control authority.',
  'I will keep stock and prices accurate, and a registered pharmacist will check prescriptions.']

export default function Register() {
  const uid = useSession()!.user.id
  const [app, setApp] = useState<{ status: string; review_note: string | null } | null>(), [at, setAt] = useState<Point | null>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const load = () => supabase.from('pharmacy_applications').select('status,review_note').eq('owner_id', uid).maybeSingle().then(r => { setApp(r.data); if (r.error) setMsg(r.error.message) })
  useEffect(() => { load() }, [uid])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!at) return setMsg('Add your store location.')
    const f = new FormData(e.currentTarget), file = f.get('document') as File
    if (file.size > 5e6) return setMsg('The file must be under 5 MB.')
    setBusy(true)
    const path = `${uid}/${crypto.randomUUID()}`
    const up = await supabase.storage.from('licences').upload(path, file)
    const error = up.error ?? (await supabase.rpc('apply_pharmacy', { a: { ...Object.fromEntries(FIELDS.map(([k]) => [k, String(f.get(k)).trim()])), ...at, document_path: path }, p_accept: f.get('accept') === 'on' })).error
    setBusy(false); setMsg(error?.message ?? ''); if (!error) load()
  }
  if (app === undefined) return <p>{msg || 'Loading…'}</p>
  if (app && app.status !== 'rejected') return <p className="card">{app.status === 'pending' ? 'Your application is under review.' : 'Approved. Refresh the page to open your dashboard.'}</p>
  return <form onSubmit={submit} className="card mx-auto max-w-2xl space-y-4 !p-8">
    <h1 className="text-3xl font-extrabold">Register your pharmacy</h1>
    {app && <p className="badge bg-red-100 text-red-800">Rejected: {app.review_note || 'check your details and apply again'}</p>}
    <div className="grid gap-4 md:grid-cols-2">{FIELDS.map(([k, label, type]) => <label key={k} className="field">{label}<input name={k} type={type ?? 'text'} required={k !== 'gstin'} className="input" /></label>)}</div>
    <label className="field">Drug licence copy (PDF, JPG or PNG)<input name="document" type="file" accept=".pdf,.jpg,.jpeg,.png" required className="input py-2" /></label>
    <LocationPicker value={at} onChange={setAt} />
    <fieldset className="rounded-xl bg-amber-50 p-4 text-sm"><legend className="font-bold">Terms and conditions</legend><ul className="list-disc space-y-1 pl-5">{TERMS.map(t => <li key={t}>{t}</li>)}</ul></fieldset>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="accept" required />I am the owner or authorised to act for them, and I accept these terms.</label>
    <p role="status">{msg}</p><ArrowFillButton className="w-full" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit for verification'}</ArrowFillButton>
  </form>
}
