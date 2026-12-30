import { useEffect, useState } from 'react'
import { MapPin } from 'lucide-react'
import { fetchCompressedJson } from './searchIndex'
import { ArrowFillButton, ArrowFillLink } from '../../components/ui/arrow-fill-button'

type PharmacyRecord = [sourceId: string, name: string | null, latitude: number, longitude: number, address: string]
type Directory = { timestamp: string; pharmacies: PharmacyRecord[] }

const PAGE_SIZE = 9
let cachedDirectory: Promise<Directory> | undefined

function loadDirectory() {
  cachedDirectory ??= fetchCompressedJson<Directory>('/pharmacies/india.json.gz').catch(error => {
    cachedDirectory = undefined
    throw error
  })
  return cachedDirectory
}

function distanceMetres(latitude: number, longitude: number, otherLatitude: number, otherLongitude: number) {
  const radians = Math.PI / 180
  const deltaLatitude = (otherLatitude - latitude) * radians
  const deltaLongitude = (otherLongitude - longitude) * radians
  const haversine = Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude * radians) * Math.cos(otherLatitude * radians) * Math.sin(deltaLongitude / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

export default function PharmacyDirectory({ latitude, longitude, area, radius, onExpand }: {
  latitude: number
  longitude: number
  area: string
  radius: number
  onExpand: () => void
}) {
  const [directory, setDirectory] = useState<Directory>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [limit, setLimit] = useState(PAGE_SIZE)

  useEffect(() => {
    let active = true
    loadDirectory().then(result => {
      if (active) setDirectory(result)
    }).catch(() => {
      if (active) setLoadFailed(true)
    })
    return () => { active = false }
  }, [attempt])

  const matches = directory?.pharmacies.map(([sourceId, name, lat, lng, address]) => ({
    sourceId, name, address, lat, lng, distance: distanceMetres(latitude, longitude, lat, lng),
  })).filter(pharmacy => pharmacy.distance <= radius).sort((first, second) => first.distance - second.distance)

  return <section aria-labelledby="directory-heading" aria-busy={!directory && !loadFailed}>
    <div className="section-heading">
      <div>
        <h2 id="directory-heading" tabIndex={-1}>Nearby pharmacies</h2>
        {matches && <p>{matches.length} mapped {matches.length === 1 ? 'pharmacy' : 'pharmacies'} near {area} · Straight-line distance</p>}
      </div>
    </div>
    {loadFailed && <div className="card flex flex-wrap items-center justify-between gap-3">
      <p role="status">The pharmacy directory couldn’t load.</p>
      <ArrowFillButton variant="outline" onClick={() => { setLoadFailed(false); setAttempt(value => value + 1) }}>Try again</ArrowFillButton>
    </div>}
    {!directory && !loadFailed && <p className="card" role="status">Loading mapped pharmacies…</p>}
    {matches?.length === 0 && <p className="card">No mapped pharmacies found within {radius / 1000} km of {area}.</p>}
    {matches && matches.length > 0 && <>
      <p className="mb-4 text-sm text-navy/75">Check stock and opening hours with the pharmacy before visiting.</p>
      <div className="results-grid">{matches.slice(0, limit).map(pharmacy => <article key={pharmacy.sourceId} className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="how-icon"><MapPin size={20} aria-hidden /></span>
          <span className="listing-stock">{pharmacy.distance < 1000
            ? `${Math.round(pharmacy.distance)} m`
            : `${(pharmacy.distance / 1000).toFixed(1)} km`} away</span>
        </div>
        <div>
          <h3 className="text-xl font-extrabold">{pharmacy.name ?? 'Unnamed pharmacy'}</h3>
          {pharmacy.address && <p className="mt-1 text-sm text-navy/75">{pharmacy.address}</p>}
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          <ArrowFillLink
            size="compact"
            className="text-sm"
            to={`https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: `${pharmacy.lat},${pharmacy.lng}` })}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`Directions in Google Maps · ${pharmacy.name ?? 'Unnamed pharmacy'}`}
          >Directions in Google Maps</ArrowFillLink>
          {/^(node|way|relation)\/\d+$/.test(pharmacy.sourceId) && (
            <a className="text-xs font-semibold text-teal underline underline-offset-4" href={`https://www.openstreetmap.org/${pharmacy.sourceId}`} target="_blank" rel="noreferrer">
              OpenStreetMap source{pharmacy.name && <span className="sr-only"> · {pharmacy.name}</span>}
            </a>
          )}
        </div>
      </article>)}</div>
    </>}
    {matches && <div className="mt-4 flex flex-wrap gap-3">
      {limit < matches.length && <ArrowFillButton variant="outline" onClick={() => setLimit(value => value + PAGE_SIZE)}>Show more pharmacies</ArrowFillButton>}
      {radius < 10000 && <ArrowFillButton variant="outline" onClick={onExpand}>Search within 10 km</ArrowFillButton>}
    </div>}
    {directory && <p className="mt-4 text-xs text-navy/75">© <a className="underline" href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Data as of {directory.timestamp.slice(0, 10)}</p>}
  </section>
}
