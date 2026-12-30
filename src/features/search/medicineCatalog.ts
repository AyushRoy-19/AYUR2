import type { Suggestion } from './SearchCombobox'
import { createSearchIndex, normalizeSearchText } from './searchIndex'
import type { Medicine } from './types'

export type CatalogMedicine = { name: string; manufacturer: string; pack: string }
type ProductRecord = [string, string, string, string, string]
type MedicineChoice = string | CatalogMedicine

const getShard = createSearchIndex<ProductRecord>('/medicines/india')
const MAX_SUGGESTIONS = 8

export function medicineLabel(medicine: Medicine) {
  return [medicine.name, medicine.strength].filter(Boolean).join(' ')
}

export async function findMedicines(input: string, medicines: Medicine[], demo = false): Promise<Suggestion<MedicineChoice>[]> {
  const query = normalizeSearchText(input)
  if (!query) return []
  const terms = query.split(' ')
  const ayurMatches = medicines.map(medicine => ({
    id: medicine.id,
    label: medicineLabel(medicine),
    detail: [demo ? 'Demo inventory' : 'AYUR inventory search', medicine.pack_size].filter(Boolean).join(' · '),
    value: medicine.id,
    normalized: normalizeSearchText(medicineLabel(medicine)),
  }))
    .filter(medicine => terms.every(term => medicine.normalized.includes(term)))
    .sort((first, second) => Number(second.normalized.startsWith(query)) - Number(first.normalized.startsWith(query)))
    .slice(0, MAX_SUGGESTIONS)

  const limit = MAX_SUGGESTIONS - ayurMatches.length
  if (demo || !limit) return ayurMatches
  const records = await getShard(query[0]).catch(error => {
    if (ayurMatches.length) return []
    throw error
  })
  const existing = new Set(ayurMatches.map(medicine => medicine.normalized))
  const exact: Suggestion<CatalogMedicine>[] = []
  const prefixes: Suggestion<CatalogMedicine>[] = []
  const partial: Suggestion<CatalogMedicine>[] = []

  for (const [id, name, manufacturer, pack, normalized] of records) {
    if (existing.has(normalized)) continue
    const matches = normalized === query ? exact
      : normalized.startsWith(query) ? prefixes
      : terms.every(term => normalized.includes(term)) ? partial
      : null
    if (!matches || matches.length >= limit) continue
    matches.push({
      id: `catalog-${id}`,
      label: name,
      detail: ['Catalog', manufacturer, pack].filter(Boolean).join(' · '),
      value: { name, manufacturer, pack },
    })
    if (exact.length >= limit) break
  }
  return [...ayurMatches, ...exact, ...prefixes, ...partial].slice(0, MAX_SUGGESTIONS)
}
