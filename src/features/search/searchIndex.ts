export function normalizeSearchText(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export async function fetchCompressedJson<T>(path: string): Promise<T> {
  const response = await fetch(path)
  if (!response.ok) throw new Error('Search data unavailable')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const file = new Blob([bytes])
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(await file.text())
  return new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).json()
}

export function createSearchIndex<Record>(directory: string) {
  const shards = new Map<string, Promise<Record[]>>()

  return function getShard(initial: string) {
    const cached = shards.get(initial)
    if (cached) return cached

    const pending = fetchCompressedJson<Record[]>(`${directory}/${initial}.json.gz`).catch(error => {
      if (shards.get(initial) === pending) shards.delete(initial)
      throw error
    })
    shards.set(initial, pending)
    if (shards.size > 6) {
      const oldest = shards.keys().next().value
      if (oldest) shards.delete(oldest)
    }
    return pending
  }
}
