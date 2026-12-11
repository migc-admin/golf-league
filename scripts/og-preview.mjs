// Local preview of an event link card (not part of the build).
//   node scripts/og-preview.mjs <org> <league> <event> <out.png> [opt-in]
// Reads public event data with the anon key in .env, draws the card exactly as
// /api/og/event does, and writes a PNG.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ImageResponse } from '@vercel/og'
import { eventCard, fetchEventForCard } from '../src/lib/ogEvent.js'
import { eventImageElement } from '../src/lib/ogEventImage.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const env = Object.fromEntries(readFileSync(`${root}.env`, 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]))
const [orgSlug, leagueSlug, eventSlug, out = 'og-event-preview.png', page = 'event'] = process.argv.slice(2)
const path = { orgSlug, leagueSlug, eventSlug, page }
const found = await fetchEventForCard(path, { supabaseUrl: env.VITE_SUPABASE_URL, anonKey: env.VITE_SUPABASE_ANON_KEY })
if (!found) { console.error('event not found'); process.exit(1) }
const meta = eventCard(found.event, found.league, path)
const font = w => readFileSync(`${root}public/og/fonts/inter-${w}.woff`)
const dataUrl = (buf, type) => `data:${type};base64,${Buffer.from(buf).toString('base64')}`
let logo = null
if (meta.card.logoUrl) {
  const r = await fetch(meta.card.logoUrl)
  const t = (r.headers.get('content-type') ?? '').split(';')[0]
  if (r.ok && (t === 'image/png' || t === 'image/jpeg')) logo = dataUrl(await r.arrayBuffer(), t)
  console.log('logo', t, logo ? 'used' : 'initials')
}
const badge = dataUrl(readFileSync(`${root}public/og/scorify-badge.png`), 'image/png')
const res = new ImageResponse(eventImageElement(meta.card, logo, badge), {
  width: 1200, height: 630,
  fonts: [400, 700, 800].map(w => ({ name: 'Inter', data: font(w), weight: w, style: 'normal' })),
})
writeFileSync(out, Buffer.from(await res.arrayBuffer()))
console.log(JSON.stringify({ ogTitle: meta.ogTitle, ogDescription: meta.ogDescription, imageUrl: meta.imageUrl, card: meta.card }, null, 1))
