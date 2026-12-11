// Link previews for public event pages (/:org/:league/:event/event) and their side-game
// buy-in pages (/:org/:league/:event/opt-in, where the printed check-in QR code points).
//
// Event pages are built in the browser, and link-preview crawlers (Messages, WhatsApp,
// Slack, Facebook, X...) don't run JavaScript, so they only ever saw the site-wide card.
// /middleware.js uses this to give crawlers the event's own title, description and image,
// and /api/og/event.js uses it to draw that image. Read-only: it only reads public event data.
//
// Plain functions with fetch, no Supabase client, so they run in Vercel's edge runtime.

export const SITE = 'https://www.scorifygolf.com'

const FORMAT_LABEL = {
  net_stroke: 'Net stroke play',
  low_gross: 'Gross stroke play',
  net_stroke_front9: 'Net front 9',
  net_stroke_back9: 'Net back 9',
  gross_stroke_front9: 'Gross front 9',
  gross_stroke_back9: 'Gross back 9',
  stableford: 'Stableford',
  stableford_gross: 'Gross Stableford',
  net_stroke_nassau: 'Nassau',
  gross_stroke_nassau: 'Nassau',
  scramble: 'Scramble',
  match_points: 'Match play',
  team_match_play: 'Team match play',
  ryder_cup: 'Ryder Cup',
}

// Crawlers that build link previews. iMessage identifies as "facebookexternalhit ... Twitterbot".
const PREVIEW_BOT = /facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|discordbot|telegrambot|applebot|skypeuripreview|redditbot|pinterest|embedly|vkshare|iframely|googlebot|bingbot|google-inspectiontool/i

export function isPreviewBot(userAgent) {
  return PREVIEW_BOT.test(userAgent ?? '')
}

/**
 * "/migc/mulligans-island/2026-dlo-invitational/event"  -> { orgSlug, leagueSlug, eventSlug, page: 'event' }
 * "/migc/mulligans-island/2026-dlo-invitational/opt-in" -> { ..., page: 'opt-in' }   else null
 */
export function parseEventPath(pathname) {
  const m = /^\/([^/]+)\/([^/]+)\/([^/]+)\/(event|opt-in)\/?$/.exec(pathname ?? '')
  if (!m) return null
  const [orgSlug, leagueSlug, eventSlug] = m.slice(1, 4).map(decodeURIComponent)
  return { orgSlug, leagueSlug, eventSlug, page: m[4] }
}

/** League initials for the logo fallback: "Mulligan's Island Golf Club" -> "MIGC". */
export function initials(name) {
  return (name ?? '').split(/\s+/).filter(Boolean).map(w => w.replace(/[^A-Za-z0-9]/g, '')[0] ?? '')
    .join('').slice(0, 4).toUpperCase() || 'G'
}

/** "2026-12-11" -> "Fri, Dec 11" */
export function shortDay(dateStr) {
  if (!dateStr) return ''
  const d = new Date(`${dateStr}T12:00:00Z`)
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** "12:00:00" -> "12:00 PM" */
export function timeText(startTime) {
  const m = /^(\d{1,2}):(\d{2})/.exec(startTime ?? '')
  if (!m) return ''
  const h = Number(m[1])
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`
}

function formatLabel(event) {
  const keys = (event.formats?.length ? event.formats : event.format ? [event.format] : []).map(k => k.replace(/_[a-z]$/, ''))
  for (const k of keys) if (FORMAT_LABEL[k]) return FORMAT_LABEL[k]
  return null
}

function isRegistrationOpen(event) {
  return event.status === 'upcoming' && event.registration_open === true
}

/** Small stable hash, so the image URL changes when the card's content changes (busts caches). */
function hash(text) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/**
 * Everything the card and the meta tags need, from an event row (with course) and its league.
 * status: 'open' (registration open) | 'final' (complete) | 'live' (in progress) | null
 */
export function eventCard(event, league, path) {
  const name = event.name || `Event #${event.event_number}`
  const leagueName = league?.name ?? ''
  const date = shortDay(event.event_date)
  const time = timeText(event.start_time)
  const course = event.course?.name ?? ''
  const optIn = path.page === 'opt-in'
  const eventStatus = isRegistrationOpen(event) ? 'open' : event.status === 'complete' ? 'final' : event.status === 'active' ? 'live' : null
  const status = optIn ? 'sidegames' : eventStatus
  const cta = optIn ? 'Tap to join side games →'
    : status === 'open' ? 'Tap to view & register →' : status === 'final' ? 'Tap to view results →' : 'Tap to view event →'
  const card = {
    eyebrow: [leagueName, event.event_number != null ? `Event #${event.event_number}` : null].filter(Boolean).join(' · '),
    title: name,
    meta: [date, time, course].filter(Boolean).join(' · '),
    status,
    format: formatLabel(event),
    cta,
    logoUrl: league?.logo_url || null,
    initials: initials(leagueName),
  }
  const version = hash(JSON.stringify(card))
  const q = new URLSearchParams({ o: path.orgSlug, l: path.leagueSlug, e: path.eventSlug, ...(optIn ? { p: 'opt-in' } : {}), v: version })
  const eventTitle = leagueName ? `${name} · ${leagueName}` : name
  return {
    card,
    ogTitle: optIn ? `Side games · ${eventTitle}` : eventTitle,
    ogDescription: [optIn ? 'Sign up and pay your buy-in' : null, date, course].filter(Boolean).join(' · '),
    imageUrl: `${SITE}/api/og/event?${q}`,
    imageAlt: optIn ? `Side game buy-ins for ${name}: ${card.meta}` : `${name}: ${card.meta}`,
    pageUrl: `${SITE}/${[path.orgSlug, path.leagueSlug, path.eventSlug].map(encodeURIComponent).join('/')}/${optIn ? 'opt-in' : 'event'}`,
  }
}

/** Reads the event and its league from Supabase's public REST API (same data the event page shows). */
export async function fetchEventForCard({ leagueSlug, eventSlug }, { supabaseUrl, anonKey }) {
  if (!supabaseUrl || !anonKey) return null
  const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` }
  const get = async path => {
    const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, { headers })
    if (!res.ok) return null
    const rows = await res.json()
    return Array.isArray(rows) ? rows[0] ?? null : null
  }
  const league = await get(`leagues?select=id,name,logo_url&slug=eq.${encodeURIComponent(leagueSlug)}&limit=1`)
  if (!league) return null
  const event = await get(`events?select=name,event_number,event_date,start_time,status,registration_open,formats,format,course:courses(name)&league_id=eq.${league.id}&slug=eq.${encodeURIComponent(eventSlug)}&limit=1`)
  if (!event) return null
  return { event, league }
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Puts the event's title, description, url and image into the app shell's <head>. */
export function injectEventMeta(html, meta) {
  const set = (attr, key, value) => {
    const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[:.]/g, m => `\\${m}`)}"[^>]*>`)
    const tag = `<meta ${attr}="${key}" content="${esc(value)}" />`
    return re.test(html) ? (html = html.replace(re, tag)) : (html = html.replace('</head>', `    ${tag}\n  </head>`))
  }
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(meta.ogTitle)}</title>`)
  set('name', 'description', meta.ogDescription)
  set('property', 'og:type', 'website')
  set('property', 'og:title', meta.ogTitle)
  set('property', 'og:description', meta.ogDescription)
  set('property', 'og:url', meta.pageUrl)
  set('property', 'og:image', meta.imageUrl)
  set('property', 'og:image:alt', meta.imageAlt)
  set('name', 'twitter:title', meta.ogTitle)
  set('name', 'twitter:description', meta.ogDescription)
  set('name', 'twitter:image', meta.imageUrl)
  set('name', 'twitter:image:alt', meta.imageAlt)
  return html
}
