import { useState } from 'react'
import { ArrowFillButton } from './ui/arrow-fill-button'
export type Point = { lat: number; lng: number }
const parse = (s: string): Point | null => {
  const m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? s.match(/(?:@|q=|^\s*)(-?\d+\.\d+),\s*(-?\d+\.\d+)/)
  if (!m) return null
  const lat = Number(m[1]), lng = Number(m[2])
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}
export default function LocationPicker({ value, onChange }: { value: Point | null; onChange: (p: Point | null) => void }) {
  const [msg, setMsg] = useState('')
  return <div className="space-y-2">
    <label className="field">Google Maps link or “latitude, longitude”<input className="input" onChange={e => { const p = parse(e.target.value); onChange(p); setMsg(p || !e.target.value ? '' : 'Short links don’t work. Open the link and copy the full address bar URL.') }} /></label>
    <ArrowFillButton variant="outline" onClick={() => navigator.geolocation.getCurrentPosition(p => onChange({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setMsg('Location unavailable.'))}>I’m at the store, use my location</ArrowFillButton>
    <p role="status" className="text-sm">{msg}</p>
    {value && <iframe title="Store location" className="h-56 w-full rounded-xl border-0" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={`https://www.google.com/maps?q=${value.lat},${value.lng}&z=16&output=embed`} />}
  </div>
}
