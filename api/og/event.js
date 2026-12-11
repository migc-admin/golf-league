// GET /api/og/event?o=<org>&l=<league>&e=<event>[&p=opt-in]&v=<version>
// Draws the 1200×630 link-preview image for one public event. Read-only.
// Cached at the edge for a day; the `v` value changes whenever the card's content changes.
// Anything missing (unknown event, no data access) sends the site-wide default image instead.
import { ImageResponse } from '@vercel/og'
import { eventCard, fetchEventForCard, SITE } from '../../src/lib/ogEvent.js'
import { eventImageElement } from '../../src/lib/ogEventImage.js'

export const config = { runtime: 'edge' }

async function fetchBuffer(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return { buf: await res.arrayBuffer(), type: res.headers.get('content-type') ?? '' }
}

function toDataUrl(buf, type) {
  let bin = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${type};base64,${btoa(bin)}`
}

// The league's uploaded logo, if it is a PNG or JPEG the image renderer can draw; else initials.
async function logoData(url) {
  if (!url) return null
  try {
    const { buf, type } = await fetchBuffer(url)
    const t = type.split(';')[0].trim()
    if (t !== 'image/png' && t !== 'image/jpeg') return null
    return toDataUrl(buf, t)
  } catch { return null }
}

export default async function handler(req) {
  const url = new URL(req.url)
  const origin = url.origin
  const path = {
    orgSlug: url.searchParams.get('o'), leagueSlug: url.searchParams.get('l'), eventSlug: url.searchParams.get('e'),
    page: url.searchParams.get('p') === 'opt-in' ? 'opt-in' : 'event',
  }
  const fallback = () => Response.redirect(`${SITE}/og/scorify-default.png`, 302)
  if (!path.orgSlug || !path.leagueSlug || !path.eventSlug) return fallback()

  try {
    const found = await fetchEventForCard(path, {
      supabaseUrl: process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL,
      anonKey: process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY,
    })
    if (!found) return fallback()
    const { card } = eventCard(found.event, found.league, path)

    const [w400, w700, w800, badge, logo] = await Promise.all([
      fetchBuffer(`${origin}/og/fonts/inter-400.woff`),
      fetchBuffer(`${origin}/og/fonts/inter-700.woff`),
      fetchBuffer(`${origin}/og/fonts/inter-800.woff`),
      fetchBuffer(`${origin}/og/scorify-badge.png`).then(r => toDataUrl(r.buf, 'image/png')).catch(() => null),
      logoData(card.logoUrl),
    ])

    return new ImageResponse(eventImageElement(card, logo, badge), {
      width: 1200,
      height: 630,
      fonts: [
        { name: 'Inter', data: w400.buf, weight: 400, style: 'normal' },
        { name: 'Inter', data: w700.buf, weight: 700, style: 'normal' },
        { name: 'Inter', data: w800.buf, weight: 800, style: 'normal' },
      ],
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' },
    })
  } catch {
    return fallback()
  }
}
