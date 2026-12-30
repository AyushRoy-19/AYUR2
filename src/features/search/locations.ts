import type { Suggestion } from './SearchCombobox'
import { createSearchIndex, normalizeSearchText as normalize } from './searchIndex'

export type Place = { name: string; state?: string; latitude: number; longitude: number }
type PlaceRecord = [number, string, string, string, number, number, string[]]

const LOCAL_PLACES = new Map<string, [number, number]>([
  ['Baguiati', [22.613, 88.427]],
  ['Salt Lake', [22.586, 88.417]],
  ['New Town', [22.592, 88.465]],
  ['Dum Dum', [22.622, 88.415]],
])
const getShard = createSearchIndex<PlaceRecord>('/places/india')

export function distanceMetres(latitude: number, longitude: number, otherLatitude: number, otherLongitude: number) {
  const radians = Math.PI / 180
  const deltaLatitude = (otherLatitude - latitude) * radians
  const deltaLongitude = (otherLongitude - longitude) * radians
  const haversine = Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(latitude * radians) * Math.cos(otherLatitude * radians) * Math.sin(deltaLongitude / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, haversine)))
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
