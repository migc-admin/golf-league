import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { eventCard, initials, injectEventMeta, isPreviewBot, parseEventPath, shortDay, timeText } from './ogEvent'

const path = { orgSlug: 'migcsd', leagueSlug: 'mulligans-island', eventSlug: 'playoffs-round-2' }
const league = { name: "Mulligan's Island Golf Club", logo_url: 'https://example.supabase.co/logo.jpg' }
const ev = (extra = {}) => ({
  name: 'Playoffs - Round 2', event_number: 12, event_date: '2026-11-15', start_time: '09:00:00',
  status: 'upcoming', registration_open: true, formats: ['net_stroke_a', 'match_points'], course: { name: 'Twin Oaks Golf Course' }, ...extra,
})

describe('event link preview helpers', () => {
  it('reads event page addresses only', () => {
    expect(parseEventPath('/migcsd/mulligans-island/playoffs-round-2/event')).toEqual({ ...path, page: 'event' })
    expect(parseEventPath('/migcsd/mulligans-island/playoffs-round-2/opt-in')).toEqual({ ...path, page: 'opt-in' })
    expect(parseEventPath('/migcsd/mulligans-island/playoffs-round-2/leaderboard')).toBeNull()
    expect(parseEventPath('/event')).toBeNull()
  })
  it('formats initials, dates and times', () => {
    expect(initials("Mulligan's Island Golf Club")).toBe('MIGC')
    expect(initials('MIGC - Special Events')).toBe('MSE')
    expect(shortDay('2026-12-11')).toBe('Fri, Dec 11')
    expect(timeText('12:00:00')).toBe('12:00 PM')
    expect(timeText('08:30:00')).toBe('8:30 AM')
    expect(timeText(null)).toBe('')
  })
  it('spots link-preview crawlers, not people', () => {
    expect(isPreviewBot('facebookexternalhit/1.1 Facebot Twitterbot/1.0')).toBe(true) // iMessage
    expect(isPreviewBot('WhatsApp/2.23.20.0')).toBe(true)
    expect(isPreviewBot('Slackbot-LinkExpanding 1.0')).toBe(true)
    expect(isPreviewBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari')).toBe(false)
  })
})

describe('eventCard', () => {
  it('builds the card and tags for an event with registration open', () => {
    const m = eventCard(ev(), league, path)
    expect(m.ogTitle).toBe("Playoffs - Round 2 · Mulligan's Island Golf Club")
    expect(m.ogDescription).toBe('Sun, Nov 15 · Twin Oaks Golf Course')
    expect(m.card).toMatchObject({
      eyebrow: "Mulligan's Island Golf Club · Event #12", meta: 'Sun, Nov 15 · 9:00 AM · Twin Oaks Golf Course',
      status: 'open', format: 'Net stroke play', cta: 'Tap to view & register →', initials: 'MIGC', logoUrl: league.logo_url,
    })
    expect(m.imageUrl).toMatch(/^https:\/\/www\.scorifygolf\.com\/api\/og\/event\?o=migcsd&l=mulligans-island&e=playoffs-round-2&v=/)
    expect(m.pageUrl).toBe('https://www.scorifygolf.com/migcsd/mulligans-island/playoffs-round-2/event')
  })
  it('shows Final and the results call to action once complete', () => {
    const m = eventCard(ev({ status: 'complete' }), league, path)
    expect(m.card.status).toBe('final')
    expect(m.card.cta).toBe('Tap to view results →')
  })
  it('changes the image version when the card changes', () => {
    expect(eventCard(ev(), league, path).imageUrl).not.toBe(eventCard(ev({ status: 'complete' }), league, path).imageUrl)
  })
})

describe('injectEventMeta', () => {
  it('replaces the site-wide tags in the app shell, leaving one of each', () => {
    const shell = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
    const html = injectEventMeta(shell, eventCard(ev({ name: 'Bob & Ray "Classic"' }), league, path))
    for (const tag of ['property="og:title"', 'property="og:description"', 'property="og:url"', 'property="og:image"', 'name="twitter:image"', 'name="twitter:title"', 'name="description"']) {
      expect(html.split(tag).length - 1, tag).toBe(1)
    }
    expect(html).toContain('<meta property="og:title" content="Bob &amp; Ray &quot;Classic&quot; · Mulligan&#39;s Island Golf Club" />'.replace('&#39;', "'"))
    expect(html).toContain('<title>Bob &amp; Ray &quot;Classic&quot; · Mulligan\'s Island Golf Club</title>')
    expect(html).not.toContain('og/scorify-default.png')
  })
})

describe('eventCard — side game buy-in page', () => {
  it('labels the card for side games and links back to the buy-in page', () => {
    const m = eventCard(ev(), league, { ...path, page: 'opt-in' })
    expect(m.ogTitle).toBe("Side games · Playoffs - Round 2 · Mulligan's Island Golf Club")
    expect(m.ogDescription).toBe('Sign up and pay your buy-in · Sun, Nov 15 · Twin Oaks Golf Course')
    expect(m.card).toMatchObject({ status: 'sidegames', cta: 'Tap to join side games →', title: 'Playoffs - Round 2', initials: 'MIGC' })
    expect(m.imageUrl).toMatch(/\/api\/og\/event\?o=migcsd&l=mulligans-island&e=playoffs-round-2&p=opt-in&v=/)
    expect(m.pageUrl).toBe('https://www.scorifygolf.com/migcsd/mulligans-island/playoffs-round-2/opt-in')
  })
  it('leaves the event page card exactly as before', () => {
    const before = eventCard(ev(), league, path)
    const after = eventCard(ev(), league, { ...path, page: 'event' })
    expect(after).toEqual(before)
  })
})
