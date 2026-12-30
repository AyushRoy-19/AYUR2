import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LocateFixed, MapPin, Package, Pill, Search as SearchIcon, TicketCheck } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import { createReservation } from '../reservations/api'
import { getMedicines, nearby } from './api'
import { DEMO_MEDICINES, findDemoStock } from './demoStock'
import SearchCombobox from './SearchCombobox'
import { findPlaces, type Place } from './locations'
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
const RESERVATION_SEARCH_KEY = 'ayur-reservation-search'
type ReservationSearch = { medicine: string; packs: number; area?: Place; here?: [number, number] }

export default function Search() {
  const [url] = useSearchParams()
  const demo = url.get('demo') === '1'
  return <SearchPage key={demo ? 'demo' : 'live'} demo={demo} />
}

function SearchPage({ demo }: { demo: boolean }) {
  const session = useSession(), go = useNavigate(), [url, setUrl] = useSearchParams()
  const { hash, key } = useLocation()
  const [returnSearch] = useState<ReservationSearch | undefined>(() => {
    if (demo || !session || url.get('resume') !== '1') return
    try {
      return JSON.parse(sessionStorage.getItem(RESERVATION_SEARCH_KEY) ?? 'null') ?? undefined
    } catch {
      return undefined
    }
  })
  const [area, setArea] = useState(returnSearch?.area)
  const requestedSort = url.get('sort')
  const sort = requestedSort === 'price' || (!demo && requestedSort === 'fresh') ? requestedSort : 'distance'
  const requestedRadius = Number(url.get('radius'))
  const radius = requestedRadius >= 1 && requestedRadius <= 10000 ? Math.floor(requestedRadius) : 5000
  const [meds, setMeds] = useState<Medicine[]>(demo ? DEMO_MEDICINES : [])
  const [med, setMed] = useState(returnSearch?.medicine ?? '')
  const [packs, setPacks] = useState(returnSearch?.packs ?? 1)
  const [catalogMedicine, setCatalogMedicine] = useState<CatalogMedicine | null>(null)
  const [stock, setStock] = useState<{ query: string; rows?: Listing[]; error?: string }>()
  const [here, setHere] = useState(returnSearch?.here), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const ids = useRef<Record<string, string>>({})
  const results = useRef<HTMLDivElement>(null)
  const medicineInput = useRef<HTMLInputElement>(null)
  const areaInput = useRef<HTMLInputElement>(null)
  const [areaEditing, setAreaEditing] = useState(false)
  const [locationReset, resetLocation] = useState(0)
  const [searchVersion, refreshSearch] = useState(0)
  const param = (k: string, v: string) => { const nextUrl = new URLSearchParams(url); nextUrl.set(k, v); setUrl(nextUrl, { replace: true }) }
  useEffect(() => {
    if (!demo) getMedicines().then(setMeds).catch(e => setMsg(safeErrorMessage(e, 'Could not load medicines right now.')))
  }, [demo])

  useEffect(() => {
    if (hash === '#medicine-search') medicineInput.current?.focus()
    else if (hash === '#directory-heading') {
      const heading = document.getElementById('directory-heading')
      if (heading) {
        heading.closest('details')?.setAttribute('open', '')
        heading.focus()
      } else areaInput.current?.focus()
    }
  }, [hash, key])

  const lookupMedicine = useCallback((input: string) => findMedicines(input, meds, demo), [meds, demo])

  function selectMedicine(choice: string | CatalogMedicine) {
    setMsg('')
    setMed(typeof choice === 'string' ? choice : '')
    setCatalogMedicine(typeof choice === 'string' ? null : choice)
  }

  function selectArea(place: Place) {
    setArea(place)
    setHere(undefined)
    setAreaEditing(false)
    setMsg('')
  }

  const [latitude, longitude] = here ?? [area?.latitude, area?.longitude]
  const areaLabel = area ? [area.name, area.state].filter(Boolean).join(', ') : ''
  const nearbyArea = here ? 'your location' : areaLabel
  const showLocationResults = !areaEditing && Boolean(nearbyArea)
  const stockQuery = JSON.stringify([med, latitude, longitude, radius, packs, searchVersion])
  const currentStock = stock?.query === stockQuery ? stock : undefined
  const rows = demo && med && showLocationResults
    ? findDemoStock(med, nearbyArea, radius, packs) : currentStock?.rows
  const checkingStock = Boolean(!demo && med && !currentStock)

  useEffect(() => {
    if (demo) return
    setStock(undefined)
    if (!med || latitude === undefined || longitude === undefined) return

    let active = true
    nearby(med, [latitude, longitude], radius, packs).then(listings => {
      if (active) setStock({ query: stockQuery, rows: listings })
    }).catch((error: Error) => {
      if (active) setStock({ query: stockQuery, error: safeErrorMessage(error, 'Could not search nearby stock right now.') })
    })
    return () => { active = false }
  }, [demo, med, packs, latitude, longitude, radius, stockQuery])

  async function reserve(r: Listing) {
    if (demo) return
    if (!session) {
      const pendingSearch: ReservationSearch = { medicine: med, packs, area, here }
      sessionStorage.setItem(RESERVATION_SEARCH_KEY, JSON.stringify(pendingSearch))
      const returnUrl = new URLSearchParams(url)
      returnUrl.set('resume', '1')
      return go('/login', { state: { from: '/?' + returnUrl } })
    }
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
  const hasMedicine = Boolean(med || catalogMedicine)
  const medicineName = catalogMedicine?.name ?? (selectedMedicine ? medicineLabel(selectedMedicine) : '')
  const packLabel = `${packs} ${packs === 1 ? 'pack' : 'packs'}`
  const sorted = [...(rows ?? [])].sort((a, b) => sort === 'price' ? a.price - b.price : sort === 'fresh' ? +new Date(b.checked_at ?? 0) - +new Date(a.checked_at ?? 0) : a.distance_m - b.distance_m)
  const directory = !demo && showLocationResults && latitude !== undefined && longitude !== undefined && <PharmacyDirectory key={`${latitude},${longitude},${radius}`} latitude={latitude} longitude={longitude}
    area={nearbyArea} radius={radius} onExpand={() => param('radius', '10000')} stockUnknown={hasMedicine} />

  return <div className="search-page">
    <section className="search-hero" aria-labelledby="search-heading">
      <div className="site-width search-hero-intro">
        <div className="search-hero-copy">
          <h1 id="search-heading">Find your medicine.<br /><span>Closer to home.</span></h1>
          <p>Find pharmacies near you. Check stock and request pickup at participating pharmacies.</p>
        </div>
        <img className="search-hero-image" src="/ayur-capsule-cutout.webp" alt="" fetchPriority="high" />
      </div>

      <div className="site-width search-tools">
        {demo && <aside className="demo-notice" aria-label="Hackathon demo">
          <div>
            <p className="font-extrabold">Hackathon demo</p>
            <p className="text-sm">Choose a demo medicine and any area to see simulated stock. Try Paracetamol, Cetirizine, or Pantoprazole.</p>
          </div>
          <Link to="/" className="text-sm font-semibold underline underline-offset-4">Exit demo</Link>
        </aside>}
        <form id="medicine-search" className="lookup-form" aria-label="Find nearby pharmacies" onSubmit={event => {
          event.preventDefault()
          if (!hasMedicine && (demo || medicineInput.current?.value.trim())) {
            setMsg('Choose a medicine from the suggestions to check its stock.')
            medicineInput.current?.focus()
            return
          }
          if (areaEditing || !showLocationResults) {
            setMsg('Choose a location from the suggestions.')
            areaInput.current?.focus()
            return
          }
          setMsg('')
          if (med && !demo) refreshSearch(version => version + 1)
          results.current?.scrollIntoView({ block: 'start' })
        }}>
          <SearchCombobox
            label="Medicine" placeholder="Search for a medicine" icon={<Pill size={19} aria-hidden />}
            selectedLabel={medicineName}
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
            onEdit={text => {
              setAreaEditing(true)
              setMsg('')
              if (!text.trim()) {
                setArea(undefined)
                setHere(undefined)
              }
            }}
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
          <ArrowFillButton className="lookup-submit" type="submit" onPointerDown={event => {
            // Keep an open suggestions list from moving the submit button before the click lands.
            if (document.activeElement === medicineInput.current || document.activeElement === areaInput.current) event.preventDefault()
          }}><SearchIcon size={17} aria-hidden /> {demo || hasMedicine ? 'Check stock' : 'Find pharmacies'}</ArrowFillButton>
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
    </section>

    <div className="site-width search-results space-y-8" ref={results}>
      {hasMedicine && showLocationResults && <section aria-labelledby="results-heading" aria-busy={checkingStock}>
        <div className="section-heading">
          <div><h2 id="results-heading">{medicineName ? `Availability for ${medicineName}` : 'Medicine availability'}</h2>
            <p>{packLabel} within {radius / 1000} km of {nearbyArea}</p>
          </div>
          {rows && rows.length > 0 && <label className="result-sort"><span id="results-sort">Sort by</span><select aria-labelledby="results-sort" className="input" value={sort} onChange={event => param('sort', event.target.value)}>
            <option value="distance">Distance</option><option value="price">Price</option>{!demo && <option value="fresh">Last stock check</option>}
          </select></label>}
        </div>
        {checkingStock && <p className="card" role="status">Checking pharmacy-reported stock…</p>}
        {currentStock?.error && <div className="card flex flex-wrap items-center justify-between gap-3">
          <p role="status">{currentStock.error}</p>
          <ArrowFillButton variant="outline" onClick={() => refreshSearch(version => version + 1)}>Try again</ArrowFillButton>
        </div>}
        {rows?.length === 0 && <div className="card flex flex-wrap items-center justify-between gap-3">
          <p>{demo ? 'No sample pharmacy has enough stock within this search radius.' : 'No nearby AYUR pharmacy has reported enough stock for this search.'}</p>
          {radius < 10000 && <ArrowFillButton variant="outline" onClick={() => param('radius', '10000')}>Check stock within 10 km</ArrowFillButton>}
        </div>}
        {rows && rows.length > 0 && <div className="results-grid">{sorted.map(r =>
          <PharmacyCard key={r.inventory_id} listing={r} packs={packs} busy={busy} onReserve={() => reserve(r)} demo={demo} />,
        )}</div>}
        {catalogMedicine && <div className="card">
          {(catalogMedicine.manufacturer || catalogMedicine.pack) && <p className="mb-3 text-sm text-navy/75">
            {[catalogMedicine.manufacturer, catalogMedicine.pack].filter(Boolean).join(' · ')}
          </p>}
          <p>This product is in the India medicines catalog. AYUR has no pharmacy stock listings linked to it yet.</p>
        </div>}
      </section>}
      {directory && (hasMedicine ? <details key={stockQuery + medicineName} className="stock-directory">
        <summary>Show nearby pharmacies with unknown stock</summary>
        {directory}
      </details> : directory)}
    </div>
    {!demo && !hasMedicine && <section className="site-width how-section" aria-labelledby="how-heading">
      <div className="section-heading"><h2 id="how-heading">How it works</h2></div>
      <div className="how-grid">{STEPS.map(({ icon: Icon, title, text }) => <div className="how-step" key={title}>
        <span className="how-icon"><Icon size={23} strokeWidth={1.65} aria-hidden /></span>
        <div><h3>{title}</h3><p>{text}</p></div>
      </div>)}</div>
    </section>}
    <p className="site-width location-credit">
      AYUR shows pharmacy stock availability only and does not provide medical advice.{' '}
      <Link to="/privacy" className="underline">Privacy &amp; Medical Notice</Link>
      {' · '}Location data by <a href="https://www.geonames.org/" className="underline">GeoNames</a>
      {' · '}Medicine catalog by <a href="/medicines/ATTRIBUTION.txt" className="underline">Shudhanshu Singh</a>
    </p>
  </div>
}
