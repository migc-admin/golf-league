/**
 * Payout Calculation Engine
 *
 * payout_config values are $ PER PLAYER with these multipliers:
 * - low_putts, ctp_N, no-flight scoring → × total field (all players)
 * - skins_a / long_drive_a / 18_net_a_1st → × Flight A player count
 * - skins_b / long_drive_b / 18_net_b_1st → × Flight B player count
 * - skins_c / long_drive_c / 18_net_c_1st → × Flight C player count
 * (any letter works — dynamic based on num_flights)
 *
 * Exception: when the prize pool is a "Fixed total" (payout_basis 'fixed'), each value is the
 * prize itself in dollars, whatever the turnout (multiplier 1). "Separate buy-in" games are still
 * $ per entrant either way, since only the players who opt in fund them.
 */

/** True when payout_config values are whole-prize dollars rather than $ per player. */
export function isFixedPrizes(event) {
  return event?.payout_basis === 'fixed'
}

import { computeSkinsPayout } from './skins.js'
import { baseSideGameKey, isBuyInEnabled, sideKeyFlight } from '../sideGames.js'

/** Most places any scoring format can pay (matches the Places to pay dropdown). */
export const MAX_PLACES = 10

/** 1 → '1st', 2 → '2nd', 11 → '11th', 22 → '22nd' */
export function ordinal(n) {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`
}

/** '3rd' → 3, '10th' → 10, anything else → null */
export function rankOfOrdinal(suffix) {
  const m = String(suffix).match(/^(\d+)(?:st|nd|rd|th)$/)
  return m ? Number(m[1]) : null
}

// 9-hole scoring formats pay 2 places by default, everything else 3.
const NINE_HOLE_FORMATS = new Set(['net_stroke_front9', 'net_stroke_back9', 'gross_stroke_front9', 'gross_stroke_back9'])

/** Places paid for a scoring format when the event hasn't chosen a number. */
export function defaultPlacesFor(format) {
  return NINE_HOLE_FORMATS.has(String(format).replace(/_[a-z]$/, '')) ? 2 : 3
}

/** Places actually paid for a scoring format on this event: the saved choice, else the default. */
export function placesFor(event, format) {
  const saved = event?.payout_places?.[format]
  const n = saved ?? defaultPlacesFor(format)
  return Math.max(0, Math.min(Number(n) || 0, MAX_PLACES))
}

// Extract base competition and rank from a ranked key (e.g. '18_net_a_2nd' → { base: '18_net_a', rank: 2 })
function getRankInfo(key) {
  const m = key.match(/^(.*)_(\d+(?:st|nd|rd|th))$/)
  return m ? { base: m[1], rank: rankOfOrdinal(m[2]) } : null
}

/** Extract flight letter (uppercase) from a per-flight key, or null for full-field keys */
export function flightLetterOf(key) {
  // skins_a, super_skins_b, long_drive_b, low_putts_c, super_ctp_a_7
  const sideFl = sideKeyFlight(key)
  if (sideFl) return sideFl
  // 18_net_a_1st, 18_gross_a_1st, f9_b_2nd, b9_c_3rd, stf_net_a_1st, gf9_a_1st, gb9_b_2nd, stf_gross_a_1st
  const scoringMatch = key.match(/^(?:18_net|18_gross|f9|b9|stf_net|gf9|gb9|stf_gross)_([a-z])_\d+(?:st|nd|rd|th)$/)
  if (scoringMatch) return scoringMatch[1].toUpperCase()
  return null
}

/**
 * Blind Partners pairs competing for `key`'s pot — the whole ranked list for a
 * whole-group key, or just that flight's pairs for a `blind_partners_x` key.
 */
function blindPartnersPairsFor(key, blindPartnersData) {
  const list = blindPartnersData ?? []
  const fl = sideKeyFlight(key)
  return fl ? list.filter(p => p.flight === fl) : list
}

/** Human-readable label for any payout key */
const RANKED_LABELS = {
  '18_net': '18-Hole Net', '18_gross': 'Low Gross', f9: 'Front 9 Net', b9: 'Back 9 Net',
  stf_net: 'Stableford Net', gf9: 'Gross Front 9', gb9: 'Gross Back 9', stf_gross: 'Stableford Gross',
}
const RANKED_KEY_RE = /^(18_net|18_gross|f9|b9|stf_net|gf9|gb9|stf_gross)(?:_([a-z]))?_(\d+(?:st|nd|rd|th))$/

export function getCategoryLabel(key) {
  // CTP handled separately
  if (key.startsWith('ctp_'))       return `Closest to Pin — Hole ${key.replace('ctp_', '')} (Full Field)`
  // super_ctp_a_7 (per flight) or super_ctp_7 (whole group)
  const superCtp = key.match(/^super_ctp_(?:([a-z])_)?(\d+)$/)
  if (superCtp) {
    return superCtp[1]
      ? `Super CTP — Hole ${superCtp[2]}, Flight ${superCtp[1].toUpperCase()}`
      : `Super CTP — Hole ${superCtp[2]}`
  }

  // Full-field side games
  if (key === 'skins')           return 'Skins (Full Field)'
  if (key === 'super_skins')     return 'Super Skins (Full Field)'
  if (key === 'long_drive')      return 'Long Drive (Full Field)'
  if (key === 'low_putts')       return 'Low Putts (Full Field)'
  if (key === 'blind_partners')  return 'Blind Partners'

  // Ranked scoring prizes, any place: '18_net_3rd', 'f9_a_4th'
  const ranked = key.match(RANKED_KEY_RE)
  if (ranked) {
    const [, fam, flLetter, place] = ranked
    return flLetter
      ? `${RANKED_LABELS[fam]} — Flight ${flLetter.toUpperCase()}, ${place}`
      : `${RANKED_LABELS[fam]} — ${place}`
  }

  // Nassau — three independent bets, always whole-field
  if (key === 'nassau_net_f9')    return 'Nassau (Net) — Front 9'
  if (key === 'nassau_net_b9')    return 'Nassau (Net) — Back 9'
  if (key === 'nassau_net_18')    return 'Nassau (Net) — Full 18'
  if (key === 'nassau_gross_f9')  return 'Nassau (Gross) — Front 9'
  if (key === 'nassau_gross_b9')  return 'Nassau (Gross) — Back 9'
  if (key === 'nassau_gross_18')  return 'Nassau (Gross) — Full 18'

  // Per-flight patterns — any letter
  const fl = flightLetterOf(key)
  if (fl) {
    if (key.startsWith('super_skins_')) return `Super Skins — Flight ${fl}`
    if (key.startsWith('skins_'))       return `Skins — Flight ${fl}`
    if (key.startsWith('long_drive_'))  return `Long Drive — Flight ${fl}`
    if (key.startsWith('low_putts_'))  return `Low Putts — Flight ${fl}`
    if (key.startsWith('blind_partners_')) return `Blind Partners — Flight ${fl}`
  }
  return key
}

// Legacy export kept for any remaining references
export const CATEGORY_LABELS = new Proxy({}, {
  get(_, key) { return getCategoryLabel(key) }
})

export function ctpLabel(holeNumber) {
  return `Closest to Pin — Hole ${holeNumber} (Full Field)`
}

/** Default per-player dollar amounts */
export const DEFAULT_PAYOUT_CONFIG = {
  // Per-flight (A/B defaults — applied to any letter)
  '18_net_a_1st': 3, '18_net_a_2nd': 2, '18_net_a_3rd': 1,
  '18_net_b_1st': 3, '18_net_b_2nd': 2, '18_net_b_3rd': 1,
  '18_gross_a_1st': 3, '18_gross_a_2nd': 2, '18_gross_a_3rd': 1,
  '18_gross_b_1st': 3, '18_gross_b_2nd': 2, '18_gross_b_3rd': 1,
  'stf_net_a_1st': 3, 'stf_net_a_2nd': 2, 'stf_net_a_3rd': 1,
  'stf_net_b_1st': 3, 'stf_net_b_2nd': 2, 'stf_net_b_3rd': 1,
  'f9_a_1st': 2, 'f9_a_2nd': 1,
  'f9_b_1st': 2, 'f9_b_2nd': 1,
  'b9_a_1st': 2, 'b9_a_2nd': 1,
  'b9_b_1st': 2, 'b9_b_2nd': 1,
  'gf9_a_1st': 2, 'gf9_a_2nd': 1,
  'gf9_b_1st': 2, 'gf9_b_2nd': 1,
  'gb9_a_1st': 2, 'gb9_a_2nd': 1,
  'gb9_b_1st': 2, 'gb9_b_2nd': 1,
  'stf_gross_a_1st': 3, 'stf_gross_a_2nd': 2, 'stf_gross_a_3rd': 1,
  'stf_gross_b_1st': 3, 'stf_gross_b_2nd': 2, 'stf_gross_b_3rd': 1,
  'skins_a': 2, 'skins_b': 2,
  'long_drive_a': 0, 'long_drive_b': 0,
  // No-flight
  '18_net_1st': 3, '18_net_2nd': 2, '18_net_3rd': 1,
  '18_gross_1st': 3, '18_gross_2nd': 2, '18_gross_3rd': 1,
  'stf_net_1st': 3, 'stf_net_2nd': 2, 'stf_net_3rd': 1,
  'f9_1st': 2, 'f9_2nd': 1,
  'b9_1st': 2, 'b9_2nd': 1,
  'gf9_1st': 2, 'gf9_2nd': 1,
  'gb9_1st': 2, 'gb9_2nd': 1,
  'stf_gross_1st': 3, 'stf_gross_2nd': 2, 'stf_gross_3rd': 1,
  'skins': 2,
  'long_drive': 0,
  // Nassau — three independent whole-field bets, winner takes the pot
  'nassau_net_f9': 2, 'nassau_net_b9': 2, 'nassau_net_18': 3,
  'nassau_gross_f9': 2, 'nassau_gross_b9': 2, 'nassau_gross_18': 3,
  // Full field
  'low_putts': 0,
  'blind_partners': 0, 'blind_partners_a': 0, 'blind_partners_b': 0,
  // Opt-in pots — funded by the buy-in, so they start at 0
  'super_skins': 0, 'super_skins_a': 0, 'super_skins_b': 0,
}

function defaultForKey(key) {
  if (DEFAULT_PAYOUT_CONFIG[key] !== undefined) return DEFAULT_PAYOUT_CONFIG[key]
  // For flights C+ use same defaults as A
  const fl = flightLetterOf(key)
  if (fl && fl !== 'A' && fl !== 'B') {
    const aKey = key.replace(`_${fl.toLowerCase()}`, '_a')
    return DEFAULT_PAYOUT_CONFIG[aKey] ?? 0
  }
  return 0
}

/**
 * Build the set of active payout keys for an event based on its formats/side games.
 * Uses num_flights (integer) for number of competitive flights.
 * Uses payout_places (jsonb) for how many places to pay per format.
 *
 * Format keys without a flight-letter suffix (e.g. 'net_stroke') indicate
 * "whole group" scoring. Flight-suffixed keys (e.g. 'net_stroke_a') indicate
 * per-flight scoring for that specific flight.
 */
export function activePayoutKeys(event) {
  const formats    = event.formats ?? (event.format ? [event.format] : ['net_stroke'])
  const sides      = event.side_game_options ?? []
  const numFlights = event.num_flights ?? (event.use_flights ? 2 : 0)
  const hasFlights = numFlights > 0
  const flightLetters = hasFlights
    ? Array.from({ length: numFlights }, (_, i) => String.fromCharCode(97 + i))  // ['a','b','c',...]
    : []
  const keys = []

  // Helper: push ranked keys for every place the event pays for this format
  // (e.g. baseKey='18_net_a', format='net_stroke', 3 places → '18_net_a_1st', '_2nd', '_3rd').
  function addRanked(baseKey, format) {
    const n = placesFor(event, format)
    Array.from({ length: n }, (_, i) => ordinal(i + 1)).forEach(p => keys.push(`${baseKey}_${p}`))
  }

  for (const fmt of formats) {
    // Net Stroke Play — Full 18
    if (fmt === 'net_stroke') {
      // Whole-group (no flight letter): always use full-field keys
      addRanked('18_net', 'net_stroke')
    } else if (/^net_stroke_[a-z]$/.test(fmt)) {
      // Per-flight: one format key per flight letter
      addRanked(`18_net_${fmt.slice(-1)}`, 'net_stroke')
    }

    // Low Gross — Full 18
    else if (fmt === 'low_gross') {
      addRanked('18_gross', 'low_gross')
    } else if (/^low_gross_[a-z]$/.test(fmt)) {
      addRanked(`18_gross_${fmt.slice(-1)}`, 'low_gross')
    }

    // Net Front 9
    else if (fmt === 'net_stroke_front9') {
      addRanked('f9', 'net_stroke_front9')
    } else if (/^net_stroke_front9_[a-z]$/.test(fmt)) {
      addRanked(`f9_${fmt.slice(-1)}`, 'net_stroke_front9')
    }

    // Net Back 9
    else if (fmt === 'net_stroke_back9') {
      addRanked('b9', 'net_stroke_back9')
    } else if (/^net_stroke_back9_[a-z]$/.test(fmt)) {
      addRanked(`b9_${fmt.slice(-1)}`, 'net_stroke_back9')
    }

    // Stableford — Net
    else if (fmt === 'stableford') {
      addRanked('stf_net', 'stableford')
    } else if (/^stableford_[a-z]$/.test(fmt)) {
      addRanked(`stf_net_${fmt.slice(-1)}`, 'stableford')
    }

    // Gross Front 9
    else if (fmt === 'gross_stroke_front9') {
      addRanked('gf9', 'gross_stroke_front9')
    } else if (/^gross_stroke_front9_[a-z]$/.test(fmt)) {
      addRanked(`gf9_${fmt.slice(-1)}`, 'gross_stroke_front9')
    }

    // Gross Back 9
    else if (fmt === 'gross_stroke_back9') {
      addRanked('gb9', 'gross_stroke_back9')
    } else if (/^gross_stroke_back9_[a-z]$/.test(fmt)) {
      addRanked(`gb9_${fmt.slice(-1)}`, 'gross_stroke_back9')
    }

    // Stableford — Gross
    else if (fmt === 'stableford_gross') {
      addRanked('stf_gross', 'stableford_gross')
    } else if (/^stableford_gross_[a-z]$/.test(fmt)) {
      addRanked(`stf_gross_${fmt.slice(-1)}`, 'stableford_gross')
    }

    // Nassau — three independent whole-field bets (Front 9 / Back 9 / Full 18),
    // net and/or gross. Not per-flight — the UI doesn't offer a per-flight option.
    else if (fmt === 'net_stroke_nassau') {
      keys.push('nassau_net_f9', 'nassau_net_b9', 'nassau_net_18')
    } else if (fmt === 'gross_stroke_nassau') {
      keys.push('nassau_gross_f9', 'nassau_gross_b9', 'nassau_gross_18')
    }

    // Team & Match Play formats — scoring/points only, no monetary payout
  }

  // Skins — any flight letter or whole-group (from side_game_options)
  sides.filter(s => s === 'skins' || s.match(/^skins_[a-z]$/)).forEach(s => keys.push(s))
  // Long Drive
  sides.filter(s => s === 'long_drive' || s.match(/^long_drive_[a-z]$/)).forEach(s => keys.push(s))
  // Low Putts — whole-group or per-flight
  sides.filter(s => s === 'low_putts' || s.match(/^low_putts_[a-z]$/)).forEach(s => keys.push(s))
  // Super Skins — whole-group or per-flight (one independent pot per flight)
  sides.filter(s => s === 'super_skins' || s.match(/^super_skins_[a-z]$/)).forEach(s => keys.push(s))
  // Super CTP — the single designated par 3 (opt-in pot). Per-flight when the
  // side game was selected per flight, otherwise one whole-group prize.
  if (event.super_ctp_hole) {
    const superCtpFlights = sides
      .map(s => s.match(/^super_ctp_([a-z])$/)?.[1])
      .filter(Boolean)
    if (superCtpFlights.length > 0) {
      superCtpFlights.forEach(fl => keys.push(`super_ctp_${fl}_${event.super_ctp_hole}`))
    } else if (sides.includes('super_ctp')) {
      keys.push(`super_ctp_${event.super_ctp_hole}`)
    }
  }
  // Blind Partners — top pair. Per flight, each flight pays its own top pair.
  sides.filter(s => s === 'blind_partners' || /^blind_partners_[a-z]$/.test(s))
    .forEach(s => keys.push(s))
  // CTP keys are dynamic (added by hole number) — handled separately in TabPayoutConfig

  return keys
}

/**
 * Returns 'field' or 'flight_X' (where X is the lowercase letter).
 */
function keyMultiplier(key) {
  const fl = flightLetterOf(key)
  if (fl) return `flight_${fl.toLowerCase()}`
  return 'field'
}

// Returns array of player_ids (multiple when tied)
function resolveWinners(key, leaderboards, sideGames, stablefordData, blindPartnersData, stablefordGrossData) {

  // Stableford Net (per-flight or whole-group)
  if (key.startsWith('stf_net_')) {
    const fl = flightLetterOf(key)
    const rank = rankOfOrdinal(key.split('_').pop())
    const list = fl
      ? (stablefordData?.[fl] ?? [])
      : Object.values(stablefordData ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Stableford Gross (per-flight or whole-group)
  if (key.startsWith('stf_gross_')) {
    const fl = flightLetterOf(key)
    const rank = rankOfOrdinal(key.split('_').pop())
    const list = fl
      ? (stablefordGrossData?.[fl] ?? [])
      : Object.values(stablefordGrossData ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Nassau — three independent whole-field bets, one winner (or tie) per bet
  if (key.startsWith('nassau_net_') || key.startsWith('nassau_gross_')) {
    const isGross = key.startsWith('nassau_gross_')
    const segment = key.split('_').pop() // 'f9' | 'b9' | '18'
    const lbKey = segment === 'f9' ? (isGross ? 'grossFront9' : 'front9')
                : segment === 'b9' ? (isGross ? 'grossBack9'  : 'back9')
                : (isGross ? 'grossFull' : 'full')
    const list = [...(leaderboards[lbKey]?.A ?? []), ...(leaderboards[lbKey]?.B ?? [])]
    const top = list.find(p => p.rank === 1)
    if (!top) return []
    return list.filter(p => p.rank === 1).map(p => p.player_id)
  }
  // Blind Partners — top (lowest combined net) pair; both partners split the
  // payout. Per flight, only that flight's pairs compete for that flight's pot.
  if (key === 'blind_partners' || /^blind_partners_[a-z]$/.test(key)) {
    const list = blindPartnersPairsFor(key, blindPartnersData)
    const top = list[0]
    if (!top) return []
    return list.filter(p => p.rank === top.rank).flatMap(p => p.player_ids)
  }

  // 18-hole net (per-flight or full field)
  if (key.startsWith('18_net_')) {
    const fl = flightLetterOf(key)
    const suffix = key.split('_').pop()
    const rank = rankOfOrdinal(suffix)
    const list = fl
      ? (leaderboards.full?.[fl] ?? [])
      : Object.values(leaderboards.full ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Low Gross (18-hole, per-flight or full field)
  if (key.startsWith('18_gross_')) {
    const fl = flightLetterOf(key)
    const suffix = key.split('_').pop()
    const rank = rankOfOrdinal(suffix)
    const list = fl
      ? (leaderboards.grossFull?.[fl] ?? [])
      : Object.values(leaderboards.grossFull ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Front 9
  if (key.startsWith('f9_')) {
    const fl = flightLetterOf(key)
    const rank = rankOfOrdinal(key.split('_').pop())
    const list = fl
      ? (leaderboards.front9?.[fl] ?? [])
      : Object.values(leaderboards.front9 ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Back 9
  if (key.startsWith('b9_')) {
    const fl = flightLetterOf(key)
    const rank = rankOfOrdinal(key.split('_').pop())
    const list = fl
      ? (leaderboards.back9?.[fl] ?? [])
      : Object.values(leaderboards.back9 ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Gross Front 9
  if (key.startsWith('gf9_')) {
    const fl = flightLetterOf(key)
    const rank = rankOfOrdinal(key.split('_').pop())
    const list = fl
      ? (leaderboards.grossFront9?.[fl] ?? [])
      : Object.values(leaderboards.grossFront9 ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Gross Back 9
  if (key.startsWith('gb9_')) {
    const fl = flightLetterOf(key)
    const rank = rankOfOrdinal(key.split('_').pop())
    const list = fl
      ? (leaderboards.grossBack9?.[fl] ?? [])
      : Object.values(leaderboards.grossBack9 ?? {}).flat()
    return list.filter(p => p.rank === rank).map(p => p.player_id)
  }
  // Low Putts (full field)
  if (key === 'low_putts') {
    const manual = sideGames.find(g => g.game_type === 'low_putts')
    if (manual?.winner_player_id) return [manual.winner_player_id]
    const top = leaderboards.putts?.[0]
    if (!top) return []
    return leaderboards.putts.filter(p => p.rank === top.rank).map(p => p.player_id)
  }
  // Long Drive — any flight letter or full field
  if (key.startsWith('long_drive')) {
    const fl = flightLetterOf(key)
    const g = sideGames.find(g =>
      g.game_type === 'long_drive' && (fl ? g.flight === fl : !g.flight || g.flight === 'overall')
    )
    return g?.winner_player_id ? [g.winner_player_id] : []
  }
  // Super CTP — opt-in pot on one designated hole, optionally per flight
  const superCtp = key.match(/^super_ctp_(?:([a-z])_)?(\d+)$/)
  if (superCtp) {
    const fl = superCtp[1]?.toUpperCase() ?? null
    const holeNum = parseInt(superCtp[2], 10)
    const g = sideGames.find(g =>
      g.game_type === 'super_ctp' && g.hole_number === holeNum &&
      (fl ? g.flight === fl : !g.flight || g.flight === 'overall')
    )
    return g?.winner_player_id ? [g.winner_player_id] : []
  }
  // CTP
  if (key.startsWith('ctp_')) {
    const holeNum = parseInt(key.replace('ctp_', ''), 10)
    const g = sideGames.find(g => g.game_type === 'ctp' && g.hole_number === holeNum)
    return g?.winner_player_id ? [g.winner_player_id] : []
  }
  return []
}

/**
 * Compute full payout summary for an event.
 *
 * @param {Object} event          — { entry_fee, payout_config }
 * @param {number} playerCount    — total non-guest players
 * @param {Object} leaderboards   — from scoring.computeLeaderboards
 * @param {Array}  sideGames
 * @param {Object} skinsResults   — { A: skinsResult, B: skinsResult, ... }
 * @param {Object} flightCounts   — { A: number, B: number, C: number, ... }
 * @param {Object} [options.stablefordData]    — from scoring.computeStableford, e.g. { A: [...], B: [...] }
 * @param {Array}  [options.blindPartnersData] — from scoring.computeBlindPartners, ranked pairs
 * @param {Object} [options.superSkinsResult]  — from skins.computeSuperSkins, { A: {...,entrantCount}, B: {...,entrantCount} }
 * @param {Object} [options.stablefordGrossData] — from scoring.computeStableford(..., true), e.g. { A: [...], B: [...] }
 * @param {Array}  [options.eventPlayers]     — event_players rows (with .player_id/.flight), used to split
 *                                      "Separate buy-in" entrant counts by flight for flight-scoped games
 */
export function computePayouts(event, playerCount, leaderboards, sideGames, skinsResults, flightCounts, options = {}) {
  const {
    stablefordData = null,
    blindPartnersData = null,
    superSkinsResult = null,
    stablefordGrossData = null,
    eventPlayers = [],
  } = options

  const config = event.payout_config ?? {}
  // Skins winners entered by the past-results import: [{ player_id, skins_won, amount }]
  const importedSkins = (event.imported_skins ?? []).filter(r => Number(r.amount) > 0 || r.skins_won > 0)

  function getFlightCount(fl) {
    if (!fl) return playerCount
    // fl is uppercase letter
    if (flightCounts?.[fl] !== undefined) return flightCounts[fl]
    // Fallback: split evenly
    const numFlights = Object.keys(flightCounts ?? {}).length || 2
    return Math.round(playerCount / numFlights)
  }

  const flightByPlayer = {}
  eventPlayers.forEach(ep => { if (ep.flight) flightByPlayer[ep.player_id] = ep.flight })

  // "Separate buy-in" pots are funded only by the players who opted in, not
  // the whole field/flight. Returns null when the game isn't buy-in-flagged
  // (or isn't a side-game key at all) so the caller falls back to the
  // flight/field count.
  function optInCount(key) {
    const base = baseSideGameKey(key)
    if (!base || !isBuyInEnabled(event, base)) return null
    const opted = event.side_game_entries?.[base] ?? []
    const fl = flightLetterOf(key)
    if (!fl) return opted.length
    return opted.filter(pid => flightByPlayer[pid] === fl).length
  }

  // "Separate buy-in" games are funded by their own opted-in entrants, not the
  // entry fee — so their pots are new money on top of the entry-fee pot, not
  // a slice of it. Sum them in so "Total Pot" reflects everything actually in
  // play, matching the per-category amounts already computed in the loop below.
  const buyInPotTotal = Object.entries(config).reduce((sum, [key, dollarVal]) => {
    if (!dollarVal || dollarVal <= 0) return sum
    const count = optInCount(key)
    return count === null ? sum : sum + (dollarVal * count)
  }, 0)

  const totalPot = ((event.payout_basis === 'fixed' && event.payout_fixed_total)
    ? event.payout_fixed_total
    : event.entry_fee * playerCount) + buyInPotTotal

  const byCategory = []
  const byPlayer   = {}

  const rankedGroups = {}
  const standaloneEntries = []

  for (const [key, dollarVal] of Object.entries(config)) {
    if (!dollarVal || dollarVal <= 0) continue
    const multiplier = keyMultiplier(key)
    const fl = multiplier.startsWith('flight_') ? multiplier.replace('flight_', '').toUpperCase() : null
    const count = optInCount(key) ?? (isFixedPrizes(event) ? 1 : getFlightCount(fl))
    const amount = Math.round(dollarVal * count * 100) / 100
    const rankInfo = getRankInfo(key)
    if (rankInfo) {
      if (!rankedGroups[rankInfo.base]) rankedGroups[rankInfo.base] = []
      rankedGroups[rankInfo.base].push({ key, rank: rankInfo.rank, amount })
    } else {
      standaloneEntries.push({ key, amount })
    }
  }

  // Process ranked groups with tie-absorption
  for (const places of Object.values(rankedGroups)) {
    places.sort((a, b) => a.rank - b.rank)
    const absorbed = new Set()

    for (let i = 0; i < places.length; i++) {
      const place = places[i]
      if (absorbed.has(place.rank)) continue

      const winners = resolveWinners(place.key, leaderboards, sideGames, stablefordData, blindPartnersData, stablefordGrossData)
      const label = getCategoryLabel(place.key)

      if (winners.length > 1) {
        let combinedAmount = place.amount
        for (let j = 1; j < winners.length && i + j < places.length; j++) {
          absorbed.add(places[i + j].rank)
          combinedAmount += places[i + j].amount
        }
        const split = Math.round((combinedAmount / winners.length) * 100) / 100
        const tieLabel = `${label} (Tied — split ${winners.length} ways)`
        byCategory.push({ key: place.key, label: tieLabel, amount: combinedAmount, playerIds: winners, isSkin: false, isTied: true })
        for (const pid of winners) {
          if (!byPlayer[pid]) byPlayer[pid] = { total: 0, items: [] }
          byPlayer[pid].total += split
          byPlayer[pid].items.push({ category: tieLabel, amount: split })
        }
      } else {
        byCategory.push({ key: place.key, label, amount: place.amount, playerId: winners[0] ?? null, playerIds: winners, isSkin: false, isTied: false })
        if (winners[0]) {
          if (!byPlayer[winners[0]]) byPlayer[winners[0]] = { total: 0, items: [] }
          byPlayer[winners[0]].total += place.amount
          byPlayer[winners[0]].items.push({ category: label, amount: place.amount })
        }
      }
    }
  }

  // Imported skins winners are paid out as recorded
  // Most skins first (bigger amount breaks a tie)
  for (const r of [...importedSkins].sort((a, b) => (b.skins_won - a.skins_won) || (Number(b.amount) - Number(a.amount)))) {
    const amount = Number(r.amount) || 0
    // Filed under the player's own flight when the event has flights (same keys as per-flight skins)
    const fl = eventPlayers.find(ep => ep.player_id === r.player_id)?.flight
    const skinsKey = fl ? `skins_${String(fl).toLowerCase()}` : 'skins'
    const label = `${getCategoryLabel(skinsKey)} (${r.skins_won} skin${r.skins_won !== 1 ? 's' : ''})`
    byCategory.push({ key: `${skinsKey}_${r.player_id}`, label, amount, playerId: r.player_id, isSkin: true })
    if (!byPlayer[r.player_id]) byPlayer[r.player_id] = { total: 0, items: [] }
    byPlayer[r.player_id].total += amount
    byPlayer[r.player_id].items.push({ category: label, amount })
  }

  // Process standalone keys (skins, super skins, long drive, low putts, ctp)
  for (const { key, amount } of standaloneEntries) {
    // Super Skins — same hole-by-hole skins payout as regular Skins, but over
    // its own pool. When scoped per flight, each flight is an independent pot
    // whose size comes from that flight's own entrant count (already applied
    // above via optInCount), so flights never share money.
    const superSkinsFlightMatch = key.match(/^super_skins_([a-z])$/)
    if (key === 'super_skins' || superSkinsFlightMatch) {
      if (!superSkinsResult) continue
      const fl = superSkinsFlightMatch ? superSkinsFlightMatch[1].toUpperCase() : 'A'
      const flResult = superSkinsResult[fl]
      if (!flResult || flResult.entrantCount === 0) continue
      for (const sp of computeSkinsPayout(flResult, amount)) {
        const label = `${getCategoryLabel(key)} (${sp.skinsWon} skin${sp.skinsWon !== 1 ? 's' : ''})`
        byCategory.push({ key: `${key}_${sp.playerId}`, label, amount: sp.total, playerId: sp.playerId, isSkin: true })
        if (!byPlayer[sp.playerId]) byPlayer[sp.playerId] = { total: 0, items: [] }
        byPlayer[sp.playerId].total += sp.total
        byPlayer[sp.playerId].items.push({ category: label, amount: sp.total })
      }
      continue
    }

    // Skins — any flight letter
    const skinsFlightMatch = key.match(/^skins_([a-z])$/)
    if (key === 'skins' || skinsFlightMatch) {
      if (importedSkins.length) continue  // winners were imported; hole scores aren't real, so don't work skins out from them
      const fl = skinsFlightMatch ? skinsFlightMatch[1].toUpperCase() : null
      const skinsResult = fl ? skinsResults?.[fl] : skinsResults?.[''] ?? Object.values(skinsResults ?? {})[0]
      if (!skinsResult) continue
      const skinPayouts = computeSkinsPayout(skinsResult, amount)
      for (const sp of skinPayouts) {
        const label = `${getCategoryLabel(key)} (${sp.skinsWon} skin${sp.skinsWon !== 1 ? 's' : ''})`
        byCategory.push({ key: `${key}_${sp.playerId}`, label, amount: sp.total, playerId: sp.playerId, isSkin: true })
        if (!byPlayer[sp.playerId]) byPlayer[sp.playerId] = { total: 0, items: [] }
        byPlayer[sp.playerId].total += sp.total
        byPlayer[sp.playerId].items.push({ category: label, amount: sp.total })
      }
      continue
    }

    // Blind Partners — both members of the winning pair are paid; they split the
    // pot as a team, so this is not a "tie" unless multiple pairs actually tie.
    if (key === 'blind_partners' || /^blind_partners_[a-z]$/.test(key)) {
      const winners = resolveWinners(key, leaderboards, sideGames, stablefordData, blindPartnersData, stablefordGrossData)
      const pairs     = blindPartnersPairsFor(key, blindPartnersData)
      const tiedPairs = pairs.filter(p => p.rank === pairs[0]?.rank).length
      const base      = getCategoryLabel(key)
      const label =
        tiedPairs > 1        ? `${base} (${tiedPairs} pairs tied — split ${winners.length} ways)`
        : winners.length > 1 ? `${base} (Winning Pair — split ${winners.length} ways)`
        : base
      const split = winners.length > 0 ? Math.round((amount / winners.length) * 100) / 100 : 0

      byCategory.push({ key, label, amount, playerId: winners[0] ?? null, playerIds: winners, isSkin: false, isTied: tiedPairs > 1 })
      for (const pid of winners) {
        if (!byPlayer[pid]) byPlayer[pid] = { total: 0, items: [] }
        byPlayer[pid].total += split
        byPlayer[pid].items.push({ category: label, amount: split })
      }
      continue
    }

    const label   = getCategoryLabel(key)
    const winners = resolveWinners(key, leaderboards, sideGames, stablefordData, blindPartnersData, stablefordGrossData)
    const isTied  = winners.length > 1
    const split   = winners.length > 0 ? Math.round((amount / winners.length) * 100) / 100 : 0
    const tieLabel = isTied ? `${label} (Tied — split ${winners.length} ways)` : label

    byCategory.push({ key, label: tieLabel, amount, playerId: winners[0] ?? null, playerIds: winners, isSkin: false, isTied })
    for (const pid of winners) {
      if (!byPlayer[pid]) byPlayer[pid] = { total: 0, items: [] }
      byPlayer[pid].total += split
      byPlayer[pid].items.push({ category: tieLabel, amount: split })
    }
  }

  const byPlayerSorted = Object.entries(byPlayer)
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([playerId, data]) => ({ playerId, ...data }))

  const totalAllocated = byCategory.reduce((s, c) => s + c.amount, 0)

  return { totalPot, buyInPotTotal, byCategory, byPlayer: byPlayerSorted, totalAllocated }
}

// Re-export for backwards compat
export { defaultForKey }
