import type { Listing, Medicine } from './types'

const PARACETAMOL_ID = 'demo-paracetamol'

export const DEMO_MEDICINES: Medicine[] = [
  { id: PARACETAMOL_ID, name: 'Paracetamol', strength: '500 mg', pack_size: '15 tablets', prescription_required: false },
  { id: 'demo-cetirizine', name: 'Cetirizine', strength: '10 mg', pack_size: '10 tablets', prescription_required: false },
  { id: 'demo-pantoprazole', name: 'Pantoprazole', strength: '40 mg', pack_size: '10 tablets', prescription_required: true },
]

type DemoPharmacy = {
  id: string
  name: string
  distanceMetres: number
  stock: Record<string, { available: number; price: number }>
}

const DEMO_PHARMACIES: DemoPharmacy[] = [
  {
    id: 'mint', name: 'Mint Demo Pharmacy', distanceMetres: 550,
    stock: {
      [PARACETAMOL_ID]: { available: 8, price: 32 },
      'demo-cetirizine': { available: 4, price: 24 },
    },
  },
  {
    id: 'fern', name: 'Fern Demo Pharmacy', distanceMetres: 1150,
    stock: {
      [PARACETAMOL_ID]: { available: 12, price: 28 },
      'demo-pantoprazole': { available: 6, price: 79 },
    },
  },
  {
    id: 'bloom', name: 'Bloom Demo Pharmacy', distanceMetres: 1900,
    stock: {
      [PARACETAMOL_ID]: { available: 3, price: 35 },
      'demo-cetirizine': { available: 10, price: 22 },
      'demo-pantoprazole': { available: 2, price: 74 },
    },
  },
]

export function findDemoStock(medicine: string, area: string, radius: number, packs: number): Listing[] {
  return DEMO_PHARMACIES.flatMap(pharmacy => {
    const stock = pharmacy.stock[medicine]
    if (!stock || stock.available < packs || pharmacy.distanceMetres > radius) return []

    return [{
      ...stock,
      inventory_id: `demo-${pharmacy.id}-${medicine}`,
      name: pharmacy.name,
      address: `Sample location near ${area}`,
      distance_m: pharmacy.distanceMetres,
      checked_at: null,
      reservable: false,
    }]
  })
}
