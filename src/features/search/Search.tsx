import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LocateFixed, MapPin, Package, Pill, Search as SearchIcon, TicketCheck } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import { createReservation } from '../reservations/api'
import { getMedicines, nearby } from './api'
import SearchCombobox from './SearchCombobox'
import { findPlaces, readPlace, type Place } from './locations'
import { findMedicines, medicineLabel, type CatalogMedicine } from './medicineCatalog'
import PharmacyCard from './PharmacyCard'
import PharmacyDirectory from './PharmacyDirectory'
import type { Listing, Medicine } from './types'
import { safeErrorMessage } from '../../lib/supabase'
import { useSession } from '../auth/session'

const STEPS = [
  { icon: SearchIcon, title: 'Find nearby stock', text: 'Compare pharmacies by distance, price, and when stock was last checked.' },
  { icon: TicketCheck, title: 'Request a hold', text: 'Choose how many packs you need and send a request to a pharmacy.' },
  { icon: Package, title: 'Pick up in person', text: 'Once the pharmacy confirms, bring your pickup code to collect your packs.' },
]

export default function Search() {
  const session = useSession(), go = useNavigate(), [url, setUrl] = useSearchParams()
  const { hash, key } = useLocation()
  const area = readPlace(url), sort = url.get('sort') ?? 'distance'
  const requestedRadius = Number(url.get('radius'))
  const radius = requestedRadius >= 1 && requestedRadius <= 10000 ? Math.floor(requestedRadius) : 5000
  const [meds, setMeds] = useState<Medicine[]>([]), [med, setMed] = useState(sessionStorage.med ?? ''), [packs, setPacks] = useState(+(sessionStorage.packs ?? 1))
  const [catalogMedicine, setCatalogMedicine] = useState<CatalogMedicine | null>(null)
  const [rows, setRows] = useState<Listing[]>(), [here, setHere] = useState<[number, number]>(), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const ids = useRef<Record<string, string>>({})
  const results = useRef<HTMLDivElement>(null)
  const medicineInput = useRef<HTMLInputElement>(null)
  const areaInput = useRef<HTMLInputElement>(null)
  const [areaEditing, setAreaEditing] = useState(false)
  const [locationReset, resetLocation] = useState(0)
  const [searchVersion, refreshSearch] = useState(0)
  const param = (k: string, v: string) => { const nextUrl = new URLSearchParams(url); nextUrl.set(k, v); setUrl(nextUrl, { replace: true }) }
  useEffect(() => { getMedicines().then(setMeds).catch(e => setMsg(safeErrorMessage(e, 'Could not load medicines right now.'))) }, [])

  useEffect(() => {
    if (hash === '#medicine-search') medicineInput.current?.focus()
    else if (hash === '#directory-heading') document.getElementById('directory-heading')?.focus()
  }, [hash, key])

  const lookupMedicine = useCallback((input: string) => findMedicines(input, meds), [meds])

  function selectMedicine(choice: string | CatalogMedicine) {
    setMsg('')
    setMed(typeof choice === 'string' ? choice : '')
    setCatalogMedicine(typeof choice === 'string' ? null : choice)
  }

  function selectArea(place: Place) {
    const nextUrl = new URLSearchParams(url)
    nextUrl.set('area', place.name)
    nextUrl.set('lat', String(place.latitude))
    nextUrl.set('lng', String(place.longitude))
    if (place.state) nextUrl.set('state', place.state)
    else nextUrl.delete('state')
    setUrl(nextUrl, { replace: true })
    setHere(undefined)
    setAreaEditing(false)
    setMsg('')
  }

  const [latitude, longitude] = here ?? [area.latitude, area.longitude]
  useEffect(() => {
    sessionStorage.med = med
    sessionStorage.packs = String(packs)
    setRows(undefined)
    if (!med) return

    let active = true
    nearby(med, [latitude, longitude], radius, packs).then(listings => {
      if (active) setRows(listings)
    }).catch((error: Error) => {
      if (active) {
        setRows([])
        setMsg(safeErrorMessage(error, 'Could not search nearby stock right now.'))
      }
    })
    return () => { active = false }
  }, [med, packs, latitude, longitude, radius, searchVersion])

  async function reserve(r: Listing) {
    if (!session) return go('/login', { state: { from: '/?' + url } })
    setBusy(true)
    const key = r.inventory_id + packs
    try { await createReservation(r.inventory_id, packs, (ids.current[key] ??= crypto.randomUUID()), r.price) }
    catch (e) {
      refreshSearch(version => version + 1)
      setMsg(safeErrorMessage(e, 'Could not create your reservation. Please try again.'))
      return
    }
    finally { setBusy(false) }
    sessionStorage.clear(); go('/reservations')
  }
  const selectedMedicine = meds.find(medicine => medicine.id === med)
  const areaLabel = [area.name, area.state].filter(Boolean).join(', ')
  const nearbyArea = here ? 'your location' : areaLabel
  const sorted = [...(rows ?? [])].sort((a, b) => sort === 'price' ? a.price - b.price : sort === 'fresh' ? +new Date(b.checked_at ?? 0) - +new Date(a.checked_at ?? 0) : a.distance_m - b.distance_m)

  return <div className="search-page">
    <section className="search-hero" aria-labelledby="search-heading">
      <img className="search-hero-image" src="/ayur-capsule.webp" alt="" fetchPriority="high" />
      <div className="search-hero-copy">
        <h1 id="search-heading">Find your medicine.<br /><span>Closer to home.</span></h1>
        <p>Find pharmacies near you. Check stock and request pickup at participating pharmacies.</p>
      </div>
    </section>

    <div className="search-tools">
      <form id="medicine-search" className="lookup-form" aria-label="Find nearby pharmacies" onSubmit={event => {
        event.preventDefault()
        if (areaEditing) {
          setMsg('Choose a location from the suggestions.')
          areaInput.current?.focus()
          return
        }
        setMsg('')
        if (med) refreshSearch(version => version + 1)
        results.current?.scrollIntoView({ block: 'start' })
      }}>
        <SearchCombobox
          label="Medicine" placeholder="Search for a medicine" icon={<Pill size={19} aria-hidden />}
          selectedLabel={catalogMedicine?.name ?? (selectedMedicine ? medicineLabel(selectedMedicine) : '')}
          inputRef={medicineInput} lookup={lookupMedicine} noMatches="No medicines match your search."
          onSelect={selectMedicine}
          onEdit={() => selectMedicine('')}
        />
        <SearchCombobox
          key={locationReset}
          label="Area" placeholder="Search a city, town, or village" icon={<MapPin size={19} aria-hidden />}
          selectedLabel={here ? 'Current location' : areaLabel}
          inputRef={areaInput} lookup={findPlaces} noMatches="No places match your search."
          onSelect={selectArea}
          onEdit={() => { setAreaEditing(true); setMsg('') }}
          onCancel={() => { setAreaEditing(false); setMsg('') }}
        />
        <label className="lookup-field lookup-packs">
          <span id="lookup-packs">Packs</span>
          <span className="lookup-control">
            <Package size={19} aria-hidden />
            <input aria-labelledby="lookup-packs" type="number" min={1} max={10} value={packs} onChange={event => {
              setMsg('')
              setPacks(Math.min(10, Math.max(1, +event.target.value || 1)))
            }} />
          </span>
        </label>
        <ArrowFillButton className="lookup-submit" type="submit"><SearchIcon size={17} aria-hidden /> Find pharmacies</ArrowFillButton>
      </form>
      <div className="lookup-meta">
        <span><MapPin size={15} aria-hidden /> Within {radius / 1000} km</span>
        <ArrowFillButton className="location-button" variant="outline" size="compact" onClick={() => navigator.geolocation.getCurrentPosition(
          position => {
            setMsg('')
            setHere([position.coords.latitude, position.coords.longitude])
            setAreaEditing(false)
            resetLocation(version => version + 1)
          },
          () => setMsg('Location unavailable. Choose an area.'),
        )}><LocateFixed size={16} aria-hidden /> {here ? 'Using your location' : 'Use my location'}</ArrowFillButton>
      </div>
      <p className={msg ? 'lookup-message' : 'sr-only'} role="status">{msg}</p>
    </div>

    <div className="search-results space-y-8" ref={results}>
      {med ? <section aria-labelledby="results-heading" aria-busy={!rows}>
        <div className="section-heading">
          <div><h2 id="results-heading">Stock listed on AYUR</h2>
            {rows && !msg && <p>{rows.length} {rows.length === 1 ? 'match' : 'matches'} near {nearbyArea}</p>}
          </div>
          {rows && rows.length > 0 && <label className="result-sort"><span id="results-sort">Sort by</span><select aria-labelledby="results-sort" className="input" value={sort} onChange={event => param('sort', event.target.value)}>
            <option value="distance">Distance</option><option value="price">Price</option><option value="fresh">Last stock check</option>
          </select></label>}
        </div>
        {!rows && <p className="card" role="status">Searching nearby stock…</p>}
        {rows?.length === 0 && !msg && <p className="card">No participating pharmacy has listed enough stock for this search.</p>}
        <div className="results-grid">{sorted.map(r => <PharmacyCard key={r.inventory_id} listing={r} packs={packs} busy={busy} onReserve={() => reserve(r)} />)}</div>
      </section> : catalogMedicine ? <section aria-labelledby="catalog-heading">
        <div className="section-heading"><h2 id="catalog-heading">{catalogMedicine.name}</h2></div>
        <div className="card">
          {(catalogMedicine.manufacturer || catalogMedicine.pack) && <p className="mb-3 text-sm text-navy/75">
            {[catalogMedicine.manufacturer, catalogMedicine.pack].filter(Boolean).join(' · ')}
          </p>}
          <p>This product is in the India medicines catalog. AYUR has no pharmacy stock listings linked to it yet.</p>
        </div>
      </section> : null}
      <PharmacyDirectory key={`${latitude},${longitude},${radius}`} latitude={latitude} longitude={longitude}
        area={nearbyArea} radius={radius} onExpand={() => param('radius', '10000')} />
    </div>
    {!med && !catalogMedicine && <section className="how-section" aria-labelledby="how-heading">
      <div className="section-heading"><h2 id="how-heading">How it works</h2></div>
      <div className="how-grid">{STEPS.map(({ icon: Icon, title, text }) => <div className="how-step" key={title}>
        <span className="how-icon"><Icon size={23} strokeWidth={1.65} aria-hidden /></span>
        <div><h3>{title}</h3><p>{text}</p></div>
      </div>)}</div>
    </section>}
    <p className="location-credit">
      AYUR shows pharmacy stock availability only and does not provide medical advice.{' '}
      <Link to="/privacy" className="underline">Privacy &amp; Medical Notice</Link>
      {' · '}Location data by <a href="https://www.geonames.org/" className="underline">GeoNames</a>
      {' · '}Medicine catalog by <a href="/medicines/ATTRIBUTION.txt" className="underline">Shudhanshu Singh</a>
    </p>
  </div>
}
