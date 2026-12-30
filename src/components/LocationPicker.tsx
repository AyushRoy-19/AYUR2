import { useState } from 'react'
import { ArrowFillButton } from './ui/arrow-fill-button'
export type Point = { lat: number; lng: number }
const parse = (s: string): Point | null => {
  const m = s.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/) ?? s.match(/(?:@|q=|^\s*)(-?\d+\.\d+),\s*(-?\d+\.\d+)/)
  return m ? { lat: +m[1], lng: +m[2] } : null
}
export default function LocationPicker({ value, onChange }: { value: Point | null; onChange: (p: Point | null) => void }) {
  const [msg, setMsg] = useState('')
  return <div className="space-y-2">
    <label className="field">Google Maps link or “latitude, longitude”<input className="input" onChange={e => { const p = parse(e.target.value); onChange(p); setMsg(p || !e.target.value ? '' : 'Short links don’t work. Open the link and copy the full address bar URL.') }} /></label>
    <ArrowFillButton variant="outline" onClick={() => navigator.geolocation.getCurrentPosition(p => onChange({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setMsg('Location unavailable.'))}>I’m at the store, use my location</ArrowFillButton>
    <p role="status" className="text-sm">{msg}</p>
    {value && <iframe title="Store location" className="h-56 w-full rounded-xl border-0" src={`https://www.google.com/maps?q=${value.lat},${value.lng}&z=16&output=embed`} />}
  </div>
}
