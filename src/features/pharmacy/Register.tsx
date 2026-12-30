import { FormEvent, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { safeErrorMessage, supabase } from '../../lib/supabase'
import { useSession } from '../auth/session'
import LocationPicker, { type Point } from '../../components/LocationPicker'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'

const ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png'])
const FIELDS: [string, string, string, number][] = [
  ['store_name', 'Store name', 'text', 120],
  ['owner_name', 'Owner’s full name', 'text', 120],
  ['phone', 'Phone', 'tel', 24],
  ['address', 'Store address', 'text', 300],
  ['licence_20', 'Retail drug licence no. (Form 20)', 'text', 64],
  ['licence_21', 'Retail drug licence no. (Form 21)', 'text', 64],
  ['licence_valid_until', 'Licence valid until', 'date', 10],
  ['gstin', 'GSTIN (optional)', 'text', 20],
  ['pharmacist_name', 'Registered pharmacist’s name', 'text', 120],
  ['pharmacist_reg', 'Pharmacist registration no.', 'text', 64],
]
const TERMS = [
  'I hold a valid drug sale licence for this store, and the details and documents given here are true.',
  'I will never stock or sell spurious, counterfeit, “first copy”, expired or unlicensed medicines.',
  'Selling spurious drugs (Drugs and Cosmetics Act, 1940, sections 17B and 27) can lead to imprisonment and fines. Ayur may suspend my store and report it to the drug control authority.',
  'I will keep stock and prices accurate, and a registered pharmacist will check prescriptions.',
]

export default function Register() {
  const uid = useSession()!.user.id
  const [app, setApp] = useState<{ status: string; review_note: string | null } | null>(), [at, setAt] = useState<Point | null>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const load = () => supabase.from('pharmacy_applications').select('status,review_note').eq('owner_id', uid).maybeSingle().then(r => { setApp(r.data); if (r.error) setMsg(safeErrorMessage(r.error, 'Could not load your application.')) })
  useEffect(() => { load() }, [uid])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (!at) return setMsg('Add your store location.')
    const f = new FormData(e.currentTarget), file = f.get('document') as File
    if (!file || file.size === 0) return setMsg('Upload your drug licence copy.')
    if (file.size > 5 * 1024 * 1024) return setMsg('The file must be under 5 MB.')
    if (!ALLOWED_TYPES.has(file.type)) return setMsg('Upload a PDF, JPG, or PNG file.')
    setBusy(true)
    const path = `${uid}/${crypto.randomUUID()}`
    const up = await supabase.storage.from('licences').upload(path, file, { contentType: file.type, upsert: false })
    const error = up.error ?? (await supabase.rpc('apply_pharmacy', { a: { ...Object.fromEntries(FIELDS.map(([k]) => [k, String(f.get(k) ?? '').trim()])), ...at, document_path: path }, p_accept: f.get('accept') === 'on' })).error
    setBusy(false); setMsg(error ? safeErrorMessage(error, 'Could not submit your application. Check your details and try again.') : ''); if (!error) load()
  }
  if (app === undefined) return <p>{msg || 'Loading…'}</p>
  if (app && app.status !== 'rejected') return <p className="card">{app.status === 'pending' ? 'Your application is under review.' : 'Approved. Refresh the page to open your dashboard.'}</p>
  return <form onSubmit={submit} className="card mx-auto max-w-2xl space-y-4 !p-8">
    <h1 className="text-3xl font-extrabold">Register your pharmacy</h1>
    {app && <p className="badge bg-red-100 text-red-800">Rejected: {app.review_note || 'check your details and apply again'}</p>}
    <div className="grid gap-4 md:grid-cols-2">{FIELDS.map(([k, label, type, maxLength]) => <label key={k} className="field">{label}<input name={k} type={type} maxLength={maxLength} required={k !== 'gstin'} className="input" /></label>)}</div>
    <label className="field">Drug licence copy (PDF, JPG or PNG)<input name="document" type="file" accept=".pdf,.jpg,.jpeg,.png" required className="input py-2" /></label>
    <LocationPicker value={at} onChange={setAt} />
    <fieldset className="rounded-xl bg-amber-50 p-4 text-sm"><legend className="font-bold">Terms and conditions</legend><ul className="list-disc space-y-1 pl-5">{TERMS.map(t => <li key={t}>{t}</li>)}</ul></fieldset>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="accept" required /><span>I am the owner or authorised to act for them, and I accept these terms and the <Link className="underline text-teal" to="/privacy">Privacy &amp; Medical Notice</Link>. Licence documents are stored privately for verification review only.</span></label>
    <p role="status">{msg}</p><ArrowFillButton className="w-full" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit for verification'}</ArrowFillButton>
  </form>
}
