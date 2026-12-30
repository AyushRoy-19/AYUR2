const MAX_FETCH_BYTES = 10 * 1024 * 1024
const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024
const FETCH_TIMEOUT_MS = 10_000

export function normalizeSearchText(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

async function readStreamWithLimit(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error('Search data exceeded size limit')
    }
    chunks.push(value)
  }
  const buffer = new ArrayBuffer(total)
  const merged = new Uint8Array(buffer)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export async function fetchCompressedJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) throw new Error('Search data unavailable')
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_FETCH_BYTES) {
    throw new Error('Search data exceeded size limit')
  }
  if (!response.body) throw new Error('Search data unavailable')
  const bytes = await readStreamWithLimit(response.body, MAX_FETCH_BYTES)
  const file = new Blob([bytes])
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return JSON.parse(new TextDecoder().decode(bytes))
  }
  const decoded = await readStreamWithLimit(
    file.stream().pipeThrough(new DecompressionStream('gzip')),
    MAX_DECOMPRESSED_BYTES,
  )
  return JSON.parse(new TextDecoder().decode(decoded))
}

export function createSearchIndex<Record>(directory: string) {
  const shards = new Map<string, Promise<Record[]>>()

  return function getShard(initial: string) {
    if (!/^[a-z0-9]$/.test(initial)) return Promise.reject(new Error('Invalid search shard'))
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
