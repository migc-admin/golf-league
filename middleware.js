// Vercel Routing Middleware.
//
// 1. Made-up top-level addresses on the main site (scorifygolf.com/some-nonsense) get a real
//    404 status instead of 200, so search engines don't index an endless set of empty pages.
//    Visitors still see the app's "page not found" screen (the body is the normal app shell).
//    The rule lives in src/lib/notFoundPaths.js.
// 2. Public event pages (/:org/:league/:event/event) and side-game buy-in pages (.../opt-in)
//    are built in the browser, and link-preview crawlers don't run JavaScript. When one asks
//    for either page, it gets the app shell with that event's title, description and preview
//    image (src/lib/ogEvent.js). People get the normal page, untouched.
import { isUnknownTopLevelPath } from './src/lib/notFoundPaths.js'
import { eventCard, fetchEventForCard, injectEventMeta, isPreviewBot, parseEventPath } from './src/lib/ogEvent.js'

export const config = { matcher: ['/:slug', '/:org/:league/:event/event', '/:org/:league/:event/opt-in'] }

const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } }) // same as @vercel/functions next()

async function eventPreview(request, url) {
  const path = parseEventPath(url.pathname)
  if (!path || !isPreviewBot(request.headers.get('user-agent'))) return next()
  try {
    const found = await fetchEventForCard(path, {
      supabaseUrl: process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL,
      anonKey: process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY,
    })
    if (!found) return next()
    const shell = await fetch(new URL('/200.html', url))
    if (!shell.ok) return next()
    const html = injectEventMeta(await shell.text(), eventCard(found.event, found.league, path))
    return new Response(html, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600' },
    })
  } catch {
    return next()
  }
}

export default async function middleware(request) {
  const url = new URL(request.url)
  if (parseEventPath(url.pathname)) return eventPreview(request, url)
  if (!isUnknownTopLevelPath(url.pathname, url.hostname)) return next()
  const shell = await fetch(new URL('/200.html', url))
  return new Response(shell.body, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=0, must-revalidate' },
  })
}
