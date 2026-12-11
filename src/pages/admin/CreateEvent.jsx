import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { hasFeature as checkFeature } from '../../lib/features'
import toast from 'react-hot-toast'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import {
  PER_FLIGHT_GAMES,
  GROUP_GAMES,
  PER_FLIGHT_FORMAT_KEYS,
  FORMAT_OPTIONS,
  PLACES_OPTIONS,
  buildFormatsArray,
  buildSideGameOptions,
} from './LeagueDetail'
import { StandingsBadge } from '../../components/ui/StandingsBadge'
import { toggleOverride } from '../../lib/standingsBuckets'
import { defaultPlacesFor } from '../../lib/engines/payouts'

export default function CreateEvent() {
  // Reached as /admin/leagues/:leagueSlug/new-event, or from a trip as
  // /admin/trips/:tripSlug/new-round (a trip's rounds are events of its hidden league).
  const { leagueSlug, tripSlug } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()

  const [league,  setLeague]  = useState(null)
  const [trip,    setTrip]    = useState(null) // { slug, name } when the league is a trip's
  const [orgTier, setOrgTier] = useState('free')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function init() {
      if (!user) return
      const { data: profile } = await supabase
        .from('profiles').select('org_id, is_owner, is_platform_admin').eq('id', user.id).single()
      if (profile?.org_id) {
        const { data: org } = await supabase
          .from('organizations').select('tier').eq('id', profile.org_id).single()
        const isPrivileged = profile?.is_owner || profile?.is_platform_admin
        setOrgTier(isPrivileged ? 'club' : (org?.tier ?? 'free'))
      }
      const cols = 'id, name, slug, season_year, standings_config, is_trip_league, trips(slug, name)'
      const { data: lg } = tripSlug
        ? await supabase.from('trips').select(`league:leagues(${cols})`).eq('slug', tripSlug).single()
            .then(({ data }) => ({ data: data?.league ?? null }))
        : await supabase.from('leagues').select(cols).eq('slug', leagueSlug).single()
      if (!lg) { navigate(tripSlug ? '/admin/trips' : '/admin/leagues'); return }
      setLeague(lg)
      const t = Array.isArray(lg.trips) ? lg.trips[0] : lg.trips
      setTrip(lg.is_trip_league && t ? t : null)
      setLoading(false)
    }
    init()
  }, [user, leagueSlug, tripSlug])

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-48 rounded-sm bg-surface-high" />
        <div className="h-96 rounded-sm bg-surface-high" />
      </div>
    )
  }

  // A trip's round always returns to its trip, never to the league pages.
  const onDone = trip ? () => navigate(`/admin/trips/${trip.slug}`, { replace: true }) : () => navigate(-1)
  return <CreateEventForm league={league} trip={trip} orgTier={orgTier} onDone={onDone} />
}

function CreateEventForm({ league, trip = null, orgTier, onDone }) {
  const canUsePro = checkFeature(orgTier ?? 'free', 'side_games')

  const [courses,      setCourses]      = useState([])
  const [courseId,     setCourseId]     = useState('')
  const [eventDate,    setEventDate]    = useState('')
  const [eventNum,     setEventNum]     = useState(1)
  // The season this event counts toward; defaults to the league's current season
  const [seasonYear,   setSeasonYear]   = useState(String(league?.season_year ?? new Date().getFullYear()))
  const [eventName,    setEventName]    = useState('')
  const [entryFee,     setEntryFee]     = useState('20')
  const [payoutBasis,  setPayoutBasis]  = useState('per_player')
  const [payoutFixed,  setPayoutFixed]  = useState('')
  const [formats,      setFormats]      = useState(new Set(['net_stroke']))
  const [formatScope,  setFormatScope]  = useState({})   // { format_key: 'flight'|'group' }
  const [payoutPlaces, setPayoutPlaces] = useState({})   // { format_key: number }
  const [sideGames,    setSideGames]    = useState(new Set())
  const [customCompetitions, setCustomCompetitions] = useState([])
  const [standingsOverrides, setStandingsOverrides] = useState({})
  const [gameScope,    setGameScope]    = useState({})   // { game_key: 'flight'|'group' }
  const [numFlights,   setNumFlights]   = useState(0)   // 0 = no flights, 2–25 = number of flights
  const [startTime,    setStartTime]    = useState('')
  const [interval,     setInterval]     = useState(10)
  const [tournamentFee,  setTournamentFee]  = useState('')
  const [venmoHandle,   setVenmoHandle]   = useState('')
  const [paypalLink,    setPaypalLink]    = useState('')
  const [zelleHandle,     setZelleHandle]     = useState('')
  const [customQuestions, setCustomQuestions] = useState([{ label: '', required: false }])
  const [scheduleItems,   setScheduleItems]   = useState([])
  const [shotgunStart,  setShotgunStart]  = useState(false)
  const [holesPlayed,   setHolesPlayed]   = useState(18)
  const [useHandicaps,  setUseHandicaps]  = useState(true)
  const [saving,        setSaving]        = useState(false)
  const [sideGameBuyIns, setSideGameBuyIns] = useState({})

  useEffect(() => {
    supabase.from('courses').select('id, name').order('name').then(({ data }) => setCourses(data ?? []))
  }, [league])

  // Next event number within the chosen season (numbering restarts each season)
  useEffect(() => {
    const season = parseInt(seasonYear, 10)
    if (!league || !season) return
    let cancelled = false
    supabase.from('events').select('event_number').eq('league_id', league.id).eq('season_year', season)
      .order('event_number', { ascending: false }).limit(1)
      .then(({ data }) => { if (!cancelled) setEventNum(data?.[0]?.event_number ? data[0].event_number + 1 : 1) })
    return () => { cancelled = true }
  }, [league, seasonYear])

  function toggleFormat(key) {
    setFormats(prev => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next })
  }
  function toggleSideGame(key) {
    setSideGames(prev => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next })
  }
  function toggleBuyIn(key) {
    setSideGameBuyIns(prev => ({ ...prev, [key]: { ...prev[key], enabled: !(prev[key]?.enabled) } }))
  }
  function setBuyInAmount(key, val) {
    setSideGameBuyIns(prev => ({ ...prev, [key]: { ...prev[key], amount: val } }))
  }

  async function handleSave(e) {
    e.preventDefault()
    if (!courseId || !eventDate || formats.size === 0) return
    setSaving(true)
    const formatsArr = buildFormatsArray(formats, formatScope, numFlights)
    const { error } = await supabase.from('events').insert({
      league_id:              league.id,
      course_id:              courseId,
      event_date:             eventDate,
      event_number:           parseInt(eventNum, 10),
      season_year:            parseInt(seasonYear, 10) || league.season_year || null,
      name:                   eventName.trim() || null,
      entry_fee:              Math.round(parseFloat(entryFee) * 100) / 100,
      payout_basis:           payoutBasis,
      payout_fixed_total:     payoutBasis === 'fixed' ? parseFloat(payoutFixed) || 0 : null,
      format:                 formatsArr[0]?.replace(/_[a-z]$/, '') ?? formatsArr[0],
      formats:                formatsArr,
      use_flights:            numFlights > 0,
      num_flights:            numFlights > 0 ? numFlights : null,
      side_game_options:      buildSideGameOptions(sideGames, gameScope, numFlights),
      standings_overrides:    standingsOverrides,
      payout_places:          Object.keys(payoutPlaces).length > 0 ? payoutPlaces : null,
      start_time:             startTime || null,
      tee_time_interval_mins: parseInt(interval, 10),
      tournament_fee:         tournamentFee ? Math.round(parseFloat(tournamentFee) * 100) / 100 : null,
      venmo_handle:           venmoHandle.trim().replace(/^@/, '') || null,
      paypal_link:            paypalLink.trim() || null,
      zelle_handle:           zelleHandle.trim() || null,
      custom_questions:       customQuestions.filter(q => q.label.trim()),
      custom_competitions:    customCompetitions.filter(c => c.trim()),
      schedule_items:         scheduleItems.filter(s => s.label.trim()),
      shotgun_start:          shotgunStart,
      holes_played:           holesPlayed,
      use_handicaps:          useHandicaps,
      status:                 'upcoming',
      side_game_buy_ins:      Object.fromEntries(
        Object.entries(sideGameBuyIns)
          .filter(([k, v]) => sideGames.has(k) && v?.enabled)
          .map(([k, v]) => [k, { enabled: true, amount: v.amount !== '' && v.amount != null ? parseFloat(v.amount) : null }])
      ),
    })
    setSaving(false)
    if (error) toast.error(error.message)
    else { toast.success(trip ? 'Round added' : 'Event created'); onDone() }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <Button variant="ghost" size="sm" onClick={onDone}>{trip ? `← ${trip.name}` : '← Back'}</Button>
      </div>

      <div className="card p-5 sm:p-6">
        <h1 className="text-xl font-bold text-ink mb-5" style={{ letterSpacing: '-0.02em' }}>
          {trip ? `New Round — ${trip.name}` : `New Event — ${league?.name ?? ''}`}
        </h1>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {/* Trips have no seasons: a round always takes the trip's own year. */}
            {!trip && <Input label="Season" type="number" min="2000" max="2100" value={seasonYear} onChange={e => setSeasonYear(e.target.value)} required />}
            <Input label={trip ? 'Round #' : 'Event #'} type="number" min="1" value={eventNum} onChange={e => setEventNum(e.target.value)} required />
            <Input label="Date" type="date" value={eventDate} onChange={e => setEventDate(e.target.value)} required className="col-span-2 sm:col-span-1" />
          </div>
          <Input label="Event Name (optional)" value={eventName} onChange={e => setEventName(e.target.value)} placeholder="e.g. Spring Opener, Member-Guest…" />
          <div>
            <label className="label">Course</label>
            <select value={courseId} onChange={e => setCourseId(e.target.value)} className="input bg-white" required>
              <option value="">Select course…</option>
              {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div className={`bg-surface-container rounded-sm px-4 py-3 ${!canUsePro ? 'opacity-50' : ''}`}>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-ink flex items-center gap-2">
                  Number of Flights
                  {!canUsePro && <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full bg-status-active-bg text-status-active-text">Pro</span>}
                </div>
                <div className="text-xs text-ink-muted mt-0.5">Flight A = highest/best players. Leave at "No flights" for a single field.</div>
              </div>
              <select
                value={numFlights}
                onChange={e => canUsePro && setNumFlights(Number(e.target.value))}
                disabled={!canUsePro}
                className="input bg-white w-36"
              >
                <option value={0}>No flights</option>
                {Array.from({ length: 24 }, (_, i) => i + 2).map(n => (
                  <option key={n} value={n}>{n} flights ({Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i)).join(', ')})</option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-surface-container rounded-sm px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-ink">Shotgun Start?</div>
              <div className="text-xs text-ink-muted mt-0.5">All groups tee off simultaneously from different holes</div>
            </div>
            <button
              type="button"
              onClick={() => setShotgunStart(v => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none ${shotgunStart ? 'bg-fairway-700' : 'bg-surface-highest'}`}
            >
              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${shotgunStart ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          <div className="bg-surface-container rounded-sm px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-ink">Holes Played</div>
              <div className="text-xs text-ink-muted mt-0.5">Defaults to 18. Select 9 for a nine-hole event.</div>
            </div>
            <div className="flex rounded-sm border border-surface-highest overflow-hidden text-sm font-semibold">
              {[18, 9].map(h => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHolesPlayed(h)}
                  className={`px-4 py-1.5 transition-colors ${holesPlayed === h ? 'bg-fairway-700 text-white' : 'bg-white text-ink hover:bg-surface-dim'}`}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-surface-container rounded-sm px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-ink">Use Handicaps</div>
              <div className="text-xs text-ink-muted mt-0.5">When off, handicap index is not required when adding players.</div>
            </div>
            <button
              type="button"
              onClick={() => setUseHandicaps(v => !v)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${useHandicaps ? 'bg-fairway-700' : 'bg-surface-highest'}`}
            >
              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${useHandicaps ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="label !mb-0">Scoring Formats</label>
            <StandingsBadge isTrip={!!trip} bucket="scoring" config={league?.standings_config} overrides={standingsOverrides} onToggle={b => setStandingsOverrides(prev => toggleOverride(prev, b, league?.standings_config))} />
          </div>
            <div className="bg-surface-container rounded-sm px-4 py-3 space-y-3">
              {FORMAT_OPTIONS.map(group => (
                <div key={group.group}>
                  <div className="text-xs text-ink-muted font-medium uppercase tracking-wide mb-1.5">{group.group}</div>
                  <div className="space-y-2">
                    {group.options.map(opt => {
                      const locked = opt.pro && !canUsePro
                      const isPerFlightEligible = PER_FLIGHT_FORMAT_KEYS.has(opt.value)
                      const fmtScope = formatScope[opt.value] ?? 'flight'
                      const flightLetters = Array.from({ length: numFlights }, (_, i) => String.fromCharCode(65 + i))
                      return (
                        <div key={opt.value} className={locked ? 'opacity-50' : ''}>
                          <div className="flex items-center gap-2.5">
                            <input type="checkbox" checked={formats.has(opt.value)}
                              onChange={() => !locked && toggleFormat(opt.value)}
                              disabled={locked} className="accent-fairway-600 w-4 h-4 shrink-0 cursor-pointer" />
                            <span className={`text-sm text-ink ${locked ? '' : 'cursor-pointer'}`} onClick={() => !locked && toggleFormat(opt.value)}>{opt.label}</span>
                            {locked && <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full bg-status-active-bg text-status-active-text">Pro</span>}
                            {formats.has(opt.value) && !locked && (
                              <div className="ml-auto flex items-center gap-1.5 shrink-0">
                                <span className="text-xs text-ink-muted">Places to pay:</span>
                                <select
                                  value={payoutPlaces[opt.value] ?? defaultPlacesFor(opt.value)}
                                  onChange={e => setPayoutPlaces(prev => ({ ...prev, [opt.value]: Number(e.target.value) }))}
                                  className="text-xs border border-surface-highest rounded px-1.5 py-0.5 bg-white"
                                >
                                  {PLACES_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
                                </select>
                              </div>
                            )}
                          </div>
                          {formats.has(opt.value) && !locked && isPerFlightEligible && numFlights > 0 && (
                            <div className="ml-6 mt-1.5 flex gap-4">
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input type="radio" checked={fmtScope === 'group'}
                                  onChange={() => setFormatScope(prev => ({ ...prev, [opt.value]: 'group' }))}
                                  className="accent-fairway-600" />
                                <span className="text-xs text-ink">Whole group</span>
                              </label>
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input type="radio" checked={fmtScope === 'flight'}
                                  onChange={() => setFormatScope(prev => ({ ...prev, [opt.value]: 'flight' }))}
                                  className="accent-fairway-600" />
                                <span className="text-xs text-ink">Per flight ({flightLetters.join(', ')})</span>
                              </label>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
            {formats.size === 0 && <p className="text-xs text-red-600 mt-1">Select at least one format.</p>}
          </div>

          <div>
            <label className="label">Side Games / Competitions</label>
            <div className="space-y-3 bg-surface-container rounded-sm px-4 py-3">
              {[...PER_FLIGHT_GAMES, ...GROUP_GAMES].map(opt => {
                const locked = opt.pro && !canUsePro
                const checked = sideGames.has(opt.key)
                const scope = gameScope[opt.key] ?? 'flight'
                const flightLetters = Array.from({ length: numFlights }, (_, i) => String.fromCharCode(65 + i))
                const isPerFlight = PER_FLIGHT_GAMES.some(g => g.key === opt.key)
                const buyIn = sideGameBuyIns[opt.key] ?? {}
                return (
                  <div key={opt.key} className={locked ? 'opacity-50' : ''}>
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input type="checkbox" checked={checked}
                        onChange={() => !locked && toggleSideGame(opt.key)}
                        disabled={locked} className="accent-fairway-600 w-4 h-4" />
                      <span className="text-sm text-ink">{opt.label}</span>
                      <StandingsBadge isTrip={!!trip} gameKey={opt.key} config={league?.standings_config} overrides={standingsOverrides} onToggle={b => setStandingsOverrides(prev => toggleOverride(prev, b, league?.standings_config))} />
                      {locked && <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full bg-status-active-bg text-status-active-text">Pro</span>}
                    </label>
                    {checked && isPerFlight && numFlights > 0 && (
                      <div className="ml-6 mt-1.5 flex gap-4">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input type="radio" checked={scope === 'flight'}
                            onChange={() => setGameScope(prev => ({ ...prev, [opt.key]: 'flight' }))}
                            className="accent-fairway-600" />
                          <span className="text-xs text-ink">Per flight ({flightLetters.join(', ')})</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input type="radio" checked={scope === 'group'}
                            onChange={() => setGameScope(prev => ({ ...prev, [opt.key]: 'group' }))}
                            className="accent-fairway-600" />
                          <span className="text-xs text-ink">Whole group</span>
                        </label>
                      </div>
                    )}
                    {checked && (
                      <div className="ml-6 mt-1.5 flex items-center gap-3">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={buyIn.enabled ?? false} onChange={() => toggleBuyIn(opt.key)} className="accent-fairway-600 w-4 h-4" />
                          <span className="text-xs text-ink">Separate buy-in</span>
                        </label>
                        {buyIn.enabled && (
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-ink-muted">$</span>
                            <input
                              type="number" min="0" step="1"
                              value={buyIn.amount ?? ''}
                              onChange={e => setBuyInAmount(opt.key, e.target.value)}
                              placeholder="0"
                              className="w-16 border border-surface-highest rounded px-2 py-0.5 text-xs focus:outline-none focus:ring-1 focus:ring-fairway-500"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="mt-3">
              <div className="space-y-2">
                {customCompetitions.map((name, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input
                      type="text"
                      value={name}
                      onChange={e => setCustomCompetitions(prev => prev.map((c, j) => j === i ? e.target.value : c))}
                      placeholder="e.g. Bingo Bango Bongo"
                      className="flex-1 border border-surface-highest rounded-sm px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-fairway-500"
                    />
                    <Button type="button" variant="ghost" size="sm" iconOnly label="Remove" className="shrink-0 hover:!text-red-600" onClick={() => setCustomCompetitions(prev => prev.filter((_, j) => j !== i))}>✕</Button>
                  </div>
                ))}
              </div>
              <Button type="button" variant="secondary" size="sm" className="mt-2"
                onClick={() => setCustomCompetitions(prev => [...prev, ''])}>
                + Add custom competition
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input label="Start Time" type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
            <Input label="Tee Interval (min)" type="number" min="1" max="60" value={interval} onChange={e => setInterval(e.target.value)} />
          </div>
          <Input label="Pot contribution ($)" type="number" step="0.01" min="0" value={entryFee} onChange={e => setEntryFee(e.target.value)} required />
          <div>
            <label className="label">Payout Pot Based On</label>
            <div className="flex gap-4 mt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="payoutBasis" value="per_player" checked={payoutBasis === 'per_player'} onChange={() => setPayoutBasis('per_player')} className="accent-fairway-600" />
                <span className="text-sm text-ink">Attendance (pot contribution × players)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="payoutBasis" value="fixed" checked={payoutBasis === 'fixed'} onChange={() => setPayoutBasis('fixed')} className="accent-fairway-600" />
                <span className="text-sm text-ink">Fixed total</span>
              </label>
            </div>
            {payoutBasis === 'fixed' && (
              <Input className="mt-2" label="Fixed Pot Total ($)" type="number" step="0.01" min="0" value={payoutFixed} onChange={e => setPayoutFixed(e.target.value)} placeholder="e.g. 500" />
            )}
          </div>
          {/* A trip round has no sign-up of its own: entry fee, payment links and questions live on the trip. */}
          {!trip && <Input label="Entry fee ($)" type="number" step="0.01" min="0" value={tournamentFee} onChange={e => setTournamentFee(e.target.value)} placeholder="e.g. 25.00 (shown on registration page)" />}

          {!trip && (
<>
          <div className="space-y-3">
            <div className="text-xs font-semibold text-ink-muted uppercase tracking-wide">Payment Links (optional)</div>
            <div>
              <label className="label">Venmo Handle</label>
              <div className="flex items-center border border-surface-highest rounded-sm overflow-hidden focus-within:ring-2 focus-within:ring-fairway-500">
                <span className="px-3 text-ink-muted text-sm border-r border-surface-highest bg-surface-container py-2">@</span>
                <input
                  type="text"
                  value={venmoHandle}
                  onChange={e => setVenmoHandle(e.target.value)}
                  placeholder="your-venmo-username"
                  className="flex-1 px-3 py-2 text-sm focus:outline-none bg-white"
                />
              </div>
            </div>
            <Input label="PayPal.me Link" value={paypalLink} onChange={e => setPaypalLink(e.target.value)} placeholder="https://paypal.me/yourhandle" />
            <div>
              <label className="label">Zelle (phone or email)</label>
              <input
                type="text"
                value={zelleHandle}
                onChange={e => setZelleHandle(e.target.value)}
                placeholder="555-555-5555 or name@email.com"
                className="input"
              />
            </div>
          </div>
</>
          )}

          {/* Schedule of Events */}
          <div className="space-y-3 bg-surface-container rounded-sm px-4 py-3">
            <p className="text-xs font-semibold text-ink-muted uppercase tracking-wide">Schedule of Events <span className="normal-case text-ink-muted font-normal">(shown on event page and registration)</span></p>
            {scheduleItems.map((item, i) => (
              <div key={i} className="bg-white rounded-sm border border-surface-border p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={item.time ?? ''}
                    onChange={e => setScheduleItems(prev => prev.map((s, j) => j === i ? { ...s, time: e.target.value } : s))}
                    className="input w-28 shrink-0"
                  />
                  <input
                    type="text"
                    value={item.label}
                    onChange={e => setScheduleItems(prev => prev.map((s, j) => j === i ? { ...s, label: e.target.value } : s))}
                    placeholder="e.g. Check-in, Tee Time, Awards…"
                    className="input flex-1"
                  />
                  <Button type="button" variant="ghost" size="sm" iconOnly label="Remove" className="shrink-0 hover:!text-red-600" onClick={() => setScheduleItems(prev => prev.filter((_, j) => j !== i))}>✕</Button>
                </div>
                <input
                  type="text"
                  value={item.description ?? ''}
                  onChange={e => setScheduleItems(prev => prev.map((s, j) => j === i ? { ...s, description: e.target.value } : s))}
                  placeholder="Description (optional)"
                  className="input text-sm"
                />
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="mt-1" onClick={() => setScheduleItems(prev => [...prev, { time: '', label: '', description: '' }])}>
              + Add item
            </Button>
          </div>

          {!trip && (
<>
          {/* Custom Registration Questions */}
          <div className="space-y-2 bg-surface-container rounded-sm px-4 py-3">
            <p className="text-xs font-semibold text-ink-muted uppercase tracking-wide">Registration Questions <span className="normal-case text-ink-muted font-normal">(shown on registration form)</span></p>
            {customQuestions.map((q, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="text"
                  value={q.label}
                  onChange={e => setCustomQuestions(prev => prev.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                  placeholder="e.g. Interested in bringing a guest?"
                  className="input flex-1"
                />
                <label className="flex items-center gap-1 text-xs text-ink-muted shrink-0 cursor-pointer">
                  <input type="checkbox" checked={q.required}
                    onChange={e => setCustomQuestions(prev => prev.map((x, j) => j === i ? { ...x, required: e.target.checked } : x))}
                    className="accent-fairway-600" />
                  Required
                </label>
                <Button type="button" variant="ghost" size="sm" iconOnly label="Remove" className="shrink-0 hover:!text-red-600" onClick={() => setCustomQuestions(prev => prev.filter((_, j) => j !== i))}>✕</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="mt-1" onClick={() => setCustomQuestions(prev => [...prev, { label: '', required: false }])}>
              + Add item
            </Button>
          </div>
</>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Event</Button>
          </div>
        </form>
      </div>
    </div>
  )
}
