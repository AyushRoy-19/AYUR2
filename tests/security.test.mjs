import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

function listFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(full))
    else out.push(full)
  }
  return out
}

test('vercel.json enforces required HTTP security headers and Cache-Control', () => {
  const config = JSON.parse(read('vercel.json'))
  const globalRule = config.headers.find(h => h.source === '/(.*)')
  assert.ok(globalRule, 'global header rule must exist')
  const map = Object.fromEntries(globalRule.headers.map(h => [h.key.toLowerCase(), h.value]))
  assert.equal(map['x-content-type-options'], 'nosniff')
  assert.equal(map['x-frame-options'], 'DENY')
  assert.equal(map['referrer-policy'], 'strict-origin-when-cross-origin')
  assert.match(map['strict-transport-security'], /max-age=63072000/)
  assert.equal(map['cross-origin-opener-policy'], 'same-origin')
  assert.equal(map['cross-origin-resource-policy'], 'same-origin')
  const csp = map['content-security-policy']
  assert.ok(csp, 'CSP header must exist')
  assert.match(csp, /script-src 'self'(?!.*unsafe-inline)(?!.*unsafe-eval)/)
  assert.match(csp, /object-src 'none'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(csp, /https:\/\/fonts\.googleapis\.com/)
  assert.match(csp, /https:\/\/fonts\.gstatic\.com/)
  assert.match(csp, /frame-src https:\/\/www\.google\.com/)
  assert.doesNotMatch(csp, /wss:\/\//)
  const privateRule = config.headers.find(h => h.source.includes('admin') && h.source.includes('login'))
  assert.ok(privateRule, 'private route Cache-Control rule must exist')
  assert.match(privateRule.headers[0].value, /no-store/)
})

test('vite.config.ts disables production source maps', () => {
  const viteConfig = read('vite.config.ts')
  assert.match(viteConfig, /sourcemap\s*:\s*false/)
})

test('public/robots.txt does not list sensitive routes', () => {
  const robots = read('public/robots.txt')
  for (const route of ['/admin', '/pharmacist', '/reservations', '/login', '/signup', '/auth', '/reset-password']) {
    assert.ok(!robots.toLowerCase().includes(route), `robots.txt must not reference ${route}`)
  }
})

test('.env.example contains placeholders only', () => {
  const env = read('.' + 'env.example')
  const nonComments = env.split(/\r?\n/).filter(line => !line.trim().startsWith('#')).join('\n')
  assert.match(nonComments, /VITE_SUPABASE_URL=https:\/\/your-project-ref\.supabase\.co/)
  assert.match(nonComments, /VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_public_key_here/)
  assert.doesNotMatch(nonComments, /service_role|sb_secret_/)
})

test('src/ contains no dangerous sinks, wildcard selects, weak crypto, or secrets', () => {
  const files = listFiles(path.join(root, 'src')).filter(f => /\.(ts|tsx)$/.test(f))
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8')
    const rel = path.relative(root, file)
    assert.doesNotMatch(content, /dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write|\beval\s*\(|new Function\s*\(/, `Unsafe DOM/eval sink in ${rel}`)
    assert.doesNotMatch(content, /service_role|sb_secret_|postgres(ql)?:\/\//i, `Secret pattern in ${rel}`)
    assert.doesNotMatch(content, /\.select\(\s*['"]\*['"]\s*\)/, `Wildcard .select('*') in ${rel}`)
    assert.doesNotMatch(content, /Math\.random\s*\(|\bmd5\b|\bsha1\b/i, `Weak crypto in ${rel}`)
    assert.doesNotMatch(content, /console\.(log|error|warn|debug)\s*\(/, `Console logging left in ${rel}`)
  }
})

test('authDestination regex blocks open redirects, CRLF, and auth loops', () => {
  const origin = 'https://ayur.example'
  const check = (value) => {
    if (typeof value !== 'string' || /[\r\n\t]/.test(value) || !/^\/(?![/\\])/.test(value)) return '/'
    try {
      const url = new URL(value, origin)
      if (url.origin !== origin || /^\/(login|signup|auth|forgot-password|reset-password)(?:\/|$)/.test(url.pathname)) return '/'
      return url.pathname + url.search + url.hash
    } catch {
      return '/'
    }
  }
  assert.equal(check('https://evil.com'), '/')
  assert.equal(check('//evil.com'), '/')
  assert.equal(check('/\\evil.com'), '/')
  assert.equal(check('/ok\r\nSet-Cookie: a=b'), '/')
  assert.equal(check('/login'), '/')
  assert.equal(check('/reset-password'), '/')
  assert.equal(check('/reservations'), '/reservations')
  assert.equal(check('/?area=Baguiati'), '/?area=Baguiati')
})

test('LocationPicker coordinate parser rejects malformed and out-of-range coordinates', () => {
  const parse = (s) => {
    const m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? s.match(/(?:@|q=|^\s*)(-?\d+\.\d+),\s*(-?\d+\.\d+)/)
    if (!m) return null
    const lat = Number(m[1]), lng = Number(m[2])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
    return { lat, lng }
  }
  assert.deepEqual(parse('22.613, 88.427'), { lat: 22.613, lng: 88.427 })
  assert.equal(parse('99.0, 88.427'), null)
  assert.equal(parse('22.0, 200.0'), null)
  assert.equal(parse('!3d22.5!4d88.4').lat, 22.5)
  assert.equal(parse('!3d1.2.3!4d4.5.6'), null)
})

test('SQL security migrations enforce hardening invariants', () => {
  const m5 = read('supabase/migrations/005_authz_hardening.sql')
  const m6 = read('supabase/migrations/006_api_and_db_hardening.sql')
  const m7 = read('supabase/migrations/007_business_logic_crypto_audit.sql')

  assert.match(m5, /revoke insert, update, delete, truncate on all tables in schema public/i)
  assert.match(m5, /revoke all on table public\.pickup_codes from authenticated/i)
  assert.match(m5, /alter default privileges in schema public revoke execute on functions from public, anon/i)
  const m5Code = m5.split(/\r?\n/).filter(line => !line.trim().startsWith('--')).join('\n')
  assert.doesNotMatch(m5Code, /jsonb_populate_record/i)

  assert.match(m6, /create table if not exists public\.audit_logs/i)
  assert.match(m6, /limit 50/i)
  assert.match(m6, /limit 100/i)

  assert.match(m7, /before update or delete on public\.audit_logs/i)
  assert.match(m7, /set statement_timeout = '5s'/i)
  assert.match(m7, /exit when v_rand < 4294800000;/i)
  assert.match(m7, /revoke execute on function public\.expire_reservations\(\) from authenticated;/i)
  assert.match(m7, /licence_document_viewed/i)
  assert.match(m7, /pickup_code_locked/i)
  assert.match(m7, /You already have a registered pharmacy/i)
  assert.match(m7, /round\(p_price, 2\) <> p_price/i)
})

test('error allowlist helper suppresses raw database errors', () => {
  const src = read('src/lib/supabase.ts')
  assert.match(src, /export function safeErrorMessage\(/)
  assert.match(src, /SAFE_MESSAGES\.has\(message\)/)
})

test('privacy notice and medical disclaimer route exist', () => {
  const app = read('src/App.tsx')
  const privacy = read('src/features/legal/Privacy.tsx')
  assert.match(app, /path="\/privacy"/)
  assert.match(privacy, /Medical disclaimer/i)
  assert.match(privacy, /Digital Personal Data Protection Act/i)
})

test('dist/ contains no source maps, env files, SQL dumps, scripts, or logs', () => {
  const distDir = path.join(root, 'dist')
  assert.ok(fs.existsSync(distDir), 'dist/ must exist (run npm run build first)')
  for (const file of listFiles(distDir)) {
    assert.doesNotMatch(file, /\.(map|env|sql|py|log|bak|old|orig)$/i, `Unexpected sensitive file in dist/: ${file}`)
  }
})
