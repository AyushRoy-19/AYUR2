import type { Suggestion } from './SearchCombobox'
import { createSearchIndex, normalizeSearchText as normalize } from './searchIndex'

export type Place = { name: string; state?: string; latitude: number; longitude: number }
type PlaceRecord = [number, string, string, string, number, number, string[]]

const DEFAULT_AREA = 'Baguiati'
const LOCAL_PLACES = new Map<string, [number, number]>([
  [DEFAULT_AREA, [22.613, 88.427]],
  ['Salt Lake', [22.586, 88.417]],
  ['New Town', [22.592, 88.465]],
  ['Dum Dum', [22.622, 88.415]],
])
const getShard = createSearchIndex<PlaceRecord>('/places/india')

export function readPlace(params: URLSearchParams): Place {
  const name = params.get('area')?.trim()
  const latitude = Number(params.get('lat'))
  const longitude = Number(params.get('lng'))
  if (name && latitude >= 6 && latitude <= 38 && longitude >= 68 && longitude <= 98) {
    return { name, state: params.get('state') || undefined, latitude, longitude }
  }

  const localName = name && LOCAL_PLACES.has(name) ? name : DEFAULT_AREA
  const [localLatitude, localLongitude] = LOCAL_PLACES.get(localName)!
  return { name: localName, latitude: localLatitude, longitude: localLongitude }
}

export async function findPlaces(input: string): Promise<Suggestion<Place>[]> {
  const query = normalize(input)
  if (!query) return []

  const suggestions: Suggestion<Place>[] = [...LOCAL_PLACES].flatMap(([name, [latitude, longitude]]) =>
    normalize(name).startsWith(query)
      ? [{ id: name, label: name, detail: 'Kolkata, West Bengal', value: { name, latitude, longitude, state: 'West Bengal' } }]
      : [],
  )
  const records = await getShard(query[0]).catch(error => {
    if (suggestions.length) return []
    throw error
  })
  const exact: Suggestion<Place>[] = []
  const prefixes: Suggestion<Place>[] = []

  for (const [id, name, state, district, latitude, longitude, aliases] of records) {
    if (exact.length >= 8 && prefixes.length >= 8) break
    const alias = aliases.find(alias => alias === query)
    const matches = alias ? exact : prefixes
    if (matches.length >= 8 || suggestions.some(place =>
      normalize(place.label) === aliases[0] && Math.abs(place.value.latitude - latitude) < 0.04 &&
      Math.abs(place.value.longitude - longitude) < 0.04,
    )) continue
    if (!alias && !aliases.some(alias =>
      alias.startsWith(query) || (query.startsWith(alias + ' ') &&
        [district, state].some(region => normalize(region).startsWith(query.slice(alias.length + 1)))),
    )) continue
    matches.push({
      id: String(id),
      label: name,
      detail: [district, state].filter(Boolean).join(', '),
      value: { name, state, latitude, longitude },
    })
  }

  return [...suggestions, ...exact, ...prefixes].slice(0, 8)
}
