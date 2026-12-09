/**
 * ScorecardExport — Landscape 11"×8.5" PNG, two cards stacked per page.
 *
 * All data columns (holes + OUT/INIT/IN/TOT/HCP/NET/PUTTS) are equal width.
 * Rows: Hole · Tee×N (yardage) · Par · S.I. · Player×4
 */

import { useRef, useState } from 'react'
import { toPng } from 'html-to-image'
import QRCode from 'qrcode'
import { getStrokesOnHole, getStrokeIndexForTee } from '../lib/engines/scoring'
import { buildPairings, matchCH } from '../lib/engines/matchPoints'
import { supabase } from '../lib/supabase'
import { ActionButton } from './ui/Button'
import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'

// ─── Mobile-safe PNG download ─────────────────────────────────────
// iOS Safari ignores <a download> — open in new tab instead so user can long-press save
function downloadPng(dataUrl, filename) {
  const isMobileSafari = /iphone|ipad|ipod/i.test(navigator.userAgent)
  if (isMobileSafari) {
    const w = window.open('', '_blank')
    if (w) {
      w.document.write(`<html><body style="margin:0;background:#000"><img src="${dataUrl}" style="max-width:100%;display:block"/></body></html>`)
      w.document.close()
    }
  } else {
    const link = document.createElement('a')
    link.download = filename
    link.href = dataUrl
    link.click()
  }
}

// ─── Layout constants ─────────────────────────────────────────────
const PAGE_W    = 1100
const PAGE_H    = 850
const PAD       = 18
const GAP       = 40   // gap between the two stacked cards, houses the cut line
const CARD_W    = PAGE_W - PAD * 2   // 1064
const CARD_H    = Math.floor((PAGE_H - PAD * 2 - GAP) / 2)

// All data columns equal width; label and INIT are narrower
const COL_LABEL = 80   // player name / row label
const COL_HOLE  = 36   // score cells + OUT/IN/TOT/INIT/HCP/NET/PUTTS all match this

const CELL_H    = 24   // row height px

// ─── Colors ───────────────────────────────────────────────────────
const GREEN     = '#1B4332'
const GOLD      = '#C9A84C'
const GRAY_BG   = '#f5f5f3'
const BORDER    = '#c0c0c0'

// ─── Export Button ────────────────────────────────────────────────
export function ExportScorecardsButton({ event, eventPlayers, course, orgName, orgSlug, orgLogoUrl }) {
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(null)
  const containerRef = useRef(null)

  const groupNums = [...new Set(
    eventPlayers.map(ep => ep.group_number).filter(Boolean)
  )].sort((a, b) => a - b)

  async function handleExport() {
    setExportError(null)
    if (!course) { setExportError('No course loaded — cannot export.'); return }
    if (groupNums.length === 0) { setExportError('No groups assigned.'); return }
    setExporting(true)
    try {
      // The scorecard is set in Inter; make sure every weight is loaded before capture
      await Promise.all(['400', '600', '700', '800'].map(w => document.fonts?.load?.(`${w} 12px Inter`)))

      // Group codes are admin-only (event_group_codes), so fetch them at export time
      const { data: codeRow } = await supabase.from('event_group_codes').select('codes').eq('event_id', event.id).maybeSingle()
      const groupCodes = codeRow?.codes ?? {}

      // Pre-fetch logo once for all groups (4s timeout, skip on failure)
      let logoDataUrl = null
      if (orgLogoUrl) {
        try {
          const ctrl = new AbortController()
          const timer = setTimeout(() => ctrl.abort(), 4000)
          const resp = await fetch(orgLogoUrl, { signal: ctrl.signal })
          clearTimeout(timer)
          const blob = await resp.blob()
          logoDataUrl = await new Promise((res, rej) => {
            const reader = new FileReader()
            reader.onload = () => res(reader.result)
            reader.onerror = rej
            reader.readAsDataURL(blob)
          })
        } catch {
          logoDataUrl = null
        }
      }

      for (const g of groupNums) {
        const players = eventPlayers
          .filter(ep => ep.group_number === g)
          .sort((a, b) => (a.group_order ?? 0) - (b.group_order ?? 0))

        const code   = groupCodes[g] ?? ''
        const qrUrl  = `${window.location.origin}/${orgSlug}/${event.league?.slug}/${event.slug}/scorecard?eid=${event.id}`
        const qrDataUrl = await QRCode.toDataURL(qrUrl, {
          width: 140, margin: 1,
          color: { dark: SC.forest, light: '#ffffff' },
        })

        const node = containerRef.current
        if (!node) continue
        node.innerHTML = ''

        const ctpHoles     = Object.keys(event.payout_config ?? {})
          .filter(k => k.startsWith('ctp_'))
          .map(k => parseInt(k.replace('ctp_', ''), 10))
          .sort((a, b) => a - b)
        const longDriveHole = event.long_drive_hole ?? null

        // Parse starting hole number from group_hole_assignments (e.g. "4A" or "4B" → 4)
        const holeAssignStr = (event.group_hole_assignments ?? {})[g] ?? null
        const startingHole = holeAssignStr ? parseInt(holeAssignStr, 10) || null : null

        // Build flight→tee map from ALL event players so every flight label
        // shows the correct tee even when a group has no player of that flight
        const globalFlightTeeMap = {}
        eventPlayers.forEach(ep => {
          if (ep.flight && ep.tee) globalFlightTeeMap[ep.flight] = ep.tee
        })

        const pageEl = buildPage({ event, course, groupNum: g, players, code, qrDataUrl, ctpHoles, longDriveHole, orgName, startingHole, holeAssignStr, orgLogoUrl: logoDataUrl, globalFlightTeeMap })
        node.appendChild(pageEl)

        // Wait for images to load
        await Promise.all(
          [...pageEl.querySelectorAll('img')].map(
            img => img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r })
          )
        )
        await new Promise(r => setTimeout(r, 80))

        const dataUrl = await toPng(pageEl, {
          pixelRatio: 3,
          cacheBust: true,
          backgroundColor: '#ffffff',
          width: PAGE_W,
          height: PAGE_H,
        })

        const link = document.createElement('a')
        const leaguePart = (event.league?.name ?? 'league').replace(/[^a-z0-9]/gi, '_').toLowerCase()
        const eventPart  = (event.name ?? `event_${event.event_number}`).replace(/[^a-z0-9]/gi, '_').toLowerCase()
        downloadPng(dataUrl, `scorecard_${leaguePart}_${eventPart}_group${g}.png`)
        await new Promise(r => setTimeout(r, 250))
      }
    } catch (err) {
      console.error('Scorecard export failed:', err)
      setExportError(err?.message ?? 'Export failed — check console for details.')
    } finally {
      if (containerRef.current) containerRef.current.innerHTML = ''
      setExporting(false)
    }
  }

  return (
    <>
      <ActionButton icon="download" onClick={handleExport} loading={exporting} disabled={groupNums.length === 0}>
        {exporting ? 'Exporting…' : 'Download'}
      </ActionButton>
      {exportError && (
        <p style={{ marginTop: 6, fontSize: 12, color: '#dc2626' }}>{exportError}</p>
      )}
      <div
        ref={containerRef}
        style={{ position: 'fixed', top: -99999, left: -99999, pointerEvents: 'none', zIndex: -1 }}
      />
    </>
  )
}

// ─── Scorecard style ──────────────────────────────────────────────
// The group scorecard only. Match play cards and the handicap sheet keep the
// GREEN / GOLD / BORDER constants above, so nothing else changes look.
const SC = {
  forest:    '#1F5135',
  gold:      '#C9962B',
  lightGold: '#E9C46A',
  green1:    '#E3EEE6',   // header cells for INIT / HCP / NET / PUTTS
  green2:    '#EEF4F0',   // INIT + HCP body cells, starting-hole tint
  gold1:     '#FBEFD5',   // OUT / IN / TOT, long-drive tint (info rows)
  gold2:     '#F6E6C2',   // OUT / IN / TOT on yardage + par rows
  gold3:     '#FDF8EE',   // OUT / IN / TOT on player rows, long-drive tint (player rows)
  paper:     '#FAF9F6',
  line:      '#D6D4CC',
  muted:     '#5F5E5A',
  ink2:      '#4A4945',
  ink:       '#1C1C1A',
  white:     '#ffffff',
  font:      'Inter, sans-serif',
}
const SC_COL_LABEL = 112   // player name / row label (holes and the rest stay COL_HOLE)
const SC_HEADER_H  = 78
const SC_FOOTER_H  = 64
const SC_HEAD_ROW  = 22
const SC_INFO_ROW  = 18
const SC_RULE      = `1.5px solid ${SC.forest}`

// A tee-colour dot. Very light tee colours (white, silver) get a fine outline so the dot still shows.
function teeDot(color, size = 8) {
  const c = color || SC.line
  const light = isLightHex(c)
  return el('span', {
    display: 'inline-block', width: size + 'px', height: size + 'px', borderRadius: '50%',
    background: c, flexShrink: '0', boxSizing: 'border-box',
    border: light ? `1px solid ${SC.muted}` : 'none',
  })
}

function isLightHex(hex) {
  const h = String(hex).replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(h)) return false
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 200
}

function strokeDot() {
  return el('span', { display: 'inline-block', width: '5px', height: '5px', borderRadius: '50%', background: SC.forest })
}

function leagueInitials(name) {
  const words = String(name ?? '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
  return (words.slice(0, 3).map(w => w[0]).join('') || 'SG').toUpperCase()
}

// ─── Page: two cards stacked ──────────────────────────────────────
function buildPage({ event, course, groupNum, players, code, qrDataUrl, ctpHoles, longDriveHole, orgName, startingHole, holeAssignStr, orgLogoUrl, globalFlightTeeMap }) {
  const page = el('div', {
    width: PAGE_W + 'px', height: PAGE_H + 'px',
    background: '#ffffff',
    display: 'flex', flexDirection: 'column',
    padding: PAD + 'px',
    boxSizing: 'border-box',
    fontFamily: SC.font,
  })
  const opts = { event, course, groupNum, players, code, qrDataUrl, ctpHoles, longDriveHole, orgName, startingHole, holeAssignStr, orgLogoUrl, globalFlightTeeMap }
  page.appendChild(buildCard(opts))
  page.appendChild(buildScorecardCutLine())
  page.appendChild(buildCard(opts))
  return page
}

// ─── Cut line (scorecard) — dashed rule with "cut here" centred in the gap ──
function buildScorecardCutLine() {
  const wrap = el('div', {
    height: GAP + 'px', flexShrink: '0',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    position: 'relative',
  })
  wrap.appendChild(el('div', {
    position: 'absolute', left: '0', right: '0', top: '50%',
    borderTop: `1px dashed ${SC.line}`,
  }))
  wrap.appendChild(txt('cut here', {
    position: 'relative', background: '#ffffff', padding: '0 10px',
    fontSize: '10px', color: SC.muted, letterSpacing: '0.04em', fontFamily: SC.font,
  }))
  return wrap
}

// ─── Cut line (match play cards) — unchanged ──────────────────────
function buildCutLine() {
  const wrap = el('div', {
    height: GAP + 'px', flexShrink: '0',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    position: 'relative',
  })
  const line = el('div', {
    position: 'absolute', left: '0', right: '0', top: '50%',
    borderTop: `1.5px dashed ${BORDER}`,
  })
  wrap.appendChild(line)
  const label = txt('✂ cut here', {
    position: 'relative', background: '#ffffff', padding: '0 10px',
    fontSize: '9px', color: '#9ca3af', letterSpacing: '0.05em',
  })
  wrap.appendChild(label)
  return wrap
}

// ─── Card ─────────────────────────────────────────────────────────
function buildCard({ event, course, groupNum, players, code, qrDataUrl, ctpHoles, longDriveHole, orgName, startingHole, holeAssignStr, orgLogoUrl, globalFlightTeeMap = {} }) {
  const parPerHole  = course.par_per_hole  ?? []
  const strokeIndex = course.stroke_index  ?? []
  const courseTees  = course.tees          ?? []
  const teeColor    = name => courseTees.find(t => t.name === name)?.color ?? null

  const eventDate = event.event_date
    ? new Date(event.event_date + 'T00:00:00').toLocaleDateString('en-US', {
        weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
      })
    : ''

  // Unique tees used by players in this group (preserving course order)
  const playerTeeNames = [...new Set(players.map(p => p.tee).filter(Boolean))]
  const groupTees  = courseTees.filter(t => playerTeeNames.includes(t.name))
  const teesToShow = groupTees.length > 0 ? groupTees : courseTees

  // Per-flight tee labels — built from this group's players, falling back to
  // the event-wide globalFlightTeeMap so every flight shows the correct tee
  // even when a group contains players of only one flight.
  const groupFlightSet = new Set(players.map(p => p.flight).filter(Boolean))
  const allFlights = new Set([...groupFlightSet, ...Object.keys(globalFlightTeeMap)])
  const teePills = [...allFlights].sort().map(f => {
    const t = players.find(p => p.flight === f && p.tee)?.tee ?? globalFlightTeeMap[f] ?? null
    return { text: t ? `Flight ${f} · ${t} tees` : `Flight ${f}`, color: t ? teeColor(t) : null, hasTee: !!t }
  })
  // If no flights at all, fall back to tee names only
  if (teePills.length === 0 && playerTeeNames.length > 0) {
    teePills.push(...playerTeeNames.map(t => ({ text: `${t} tees`, color: teeColor(t), hasTee: true })))
  }

  const card = el('div', {
    width: CARD_W + 'px',
    height: CARD_H + 'px',
    background: SC.white,
    border: SC_RULE,
    borderRadius: '12px',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    flexShrink: '0',
    fontFamily: SC.font,
    color: SC.ink,
  })

  // ── Header (white): logo | eyebrow, title, meta | tee pills | group box ──
  const header = el('div', {
    height: SC_HEADER_H + 'px', boxSizing: 'border-box',
    background: SC.white,
    padding: '0 12px 0 14px',
    display: 'flex', alignItems: 'center', gap: '12px',
    flexShrink: '0',
  })

  if (orgLogoUrl) {
    const logo = document.createElement('img')
    logo.src = orgLogoUrl
    Object.assign(logo.style, { width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', flexShrink: '0', border: `1px solid ${SC.line}`, boxSizing: 'border-box' })
    header.appendChild(logo)
  } else {
    const badge = el('div', {
      width: '40px', height: '40px', borderRadius: '50%', background: SC.forest, flexShrink: '0',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    })
    badge.appendChild(txt(leagueInitials(orgName), { color: SC.lightGold, fontSize: '13px', fontWeight: '800', letterSpacing: '0.02em' }))
    header.appendChild(badge)
  }

  const hText = el('div', { flex: '1', minWidth: '0' })
  const eyebrow = [orgName ?? 'Scorify Golf', event.name].filter(Boolean).join(' · ')
  hText.appendChild(txt(eyebrow, {
    display: 'block', color: SC.forest, fontSize: '10px', fontWeight: '700',
    textTransform: 'uppercase', letterSpacing: '0.08em', lineHeight: '1.3',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  }))
  hText.appendChild(txt(`Event #${event.event_number}`, {
    display: 'block', color: SC.ink, fontSize: '18px', fontWeight: '800', lineHeight: '1.25', letterSpacing: '-0.01em',
  }))
  hText.appendChild(txt([course.name, eventDate].filter(Boolean).join(' · '), {
    display: 'block', color: SC.muted, fontSize: '11px', lineHeight: '1.35',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  }))
  header.appendChild(hText)

  if (teePills.length > 0) {
    const pills = el('div', { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: '0' })
    teePills.forEach(p => {
      const pill = el('div', {
        display: 'inline-flex', alignItems: 'center', gap: '6px',
        border: `1px solid ${SC.line}`, borderRadius: '999px', padding: '3px 10px',
        background: SC.white, whiteSpace: 'nowrap',
      })
      if (p.hasTee) pill.appendChild(teeDot(p.color, 8))
      pill.appendChild(txt(p.text, { fontSize: '10.5px', fontWeight: '600', color: SC.ink2 }))
      pills.appendChild(pill)
    })
    header.appendChild(pills)
  }

  const teeTime = computeTeeTime(event.start_time, event.shotgun_start ? 0 : (event.tee_time_interval_mins ?? 10), groupNum)
  const groupBox = el('div', {
    border: SC_RULE, borderRadius: '10px', padding: '4px 14px 4px',
    background: SC.white, textAlign: 'center', flexShrink: '0', minWidth: '64px', boxSizing: 'border-box',
  })
  groupBox.appendChild(txt('Group', {
    display: 'block', fontSize: '8.5px', fontWeight: '700', color: SC.muted,
    textTransform: 'uppercase', letterSpacing: '0.12em', lineHeight: '1.2',
  }))
  groupBox.appendChild(txt(String(groupNum), {
    display: 'block', fontSize: '30px', fontWeight: '800', color: SC.forest, lineHeight: '1',
  }))
  if (teeTime) {
    groupBox.appendChild(txt(teeTime, {
      display: 'block', fontSize: '13px', fontWeight: '700', color: SC.ink, lineHeight: '1.2', marginTop: '2px', whiteSpace: 'nowrap',
    }))
  }
  header.appendChild(groupBox)
  card.appendChild(header)

  // ── Score table ──────────────────────────────────────────────────
  // Player rows take what is left of the card (about 40px), so 2 cards always fit the page.
  const tableSpace = CARD_H - 3 - SC_HEADER_H - SC_FOOTER_H - SC_HEAD_ROW - SC_INFO_ROW * (teesToShow.length + 2) - 2
  const playerRowH = Math.max(24, Math.min(40, Math.floor(tableSpace / 4)))
  card.appendChild(buildTable({ course, parPerHole, strokeIndex, teesToShow, players, longDriveHole, startingHole, playerRowH }))
  card.appendChild(el('div', { flex: '1', background: SC.white }))  // absorbs any spare height above the footer

  // ── Footer ───────────────────────────────────────────────────────
  const footer = el('div', {
    height: SC_FOOTER_H + 'px', boxSizing: 'border-box',
    display: 'flex', alignItems: 'center', gap: '14px',
    padding: '0 14px',
    background: SC.paper,
    borderTop: SC_RULE,
    flexShrink: '0',
  })
  if (qrDataUrl) {
    const qrWrap = el('div', { background: SC.white, padding: '3px', borderRadius: '6px', border: `1px solid ${SC.line}`, flexShrink: '0', display: 'flex' })
    const img = document.createElement('img')
    img.src = qrDataUrl
    Object.assign(img.style, { width: '48px', height: '48px', display: 'block' })
    qrWrap.appendChild(img)
    footer.appendChild(qrWrap)
  }
  const ftxt = el('div', { flexShrink: '0' })
  ftxt.appendChild(txt('Scan to enter scores', {
    display: 'block', fontSize: '10px', color: SC.muted, lineHeight: '1.3',
  }))
  if (code) {
    const codeRow = el('div', { display: 'flex', alignItems: 'baseline', gap: '8px' })
    codeRow.appendChild(txt('Access code', { fontSize: '11px', color: SC.ink2, fontWeight: '600' }))
    codeRow.appendChild(txt(code, {
      fontSize: '24px', fontWeight: '800', color: SC.forest, letterSpacing: '0.2em', lineHeight: '1.15',
    }))
    ftxt.appendChild(codeRow)
  }
  footer.appendChild(ftxt)

  // ── Competitions (Starting hole + CTP + Long drive) ──────────────
  const hasCtp = ctpHoles && ctpHoles.length > 0
  const hasLd  = !!longDriveHole
  const hasStart = !!startingHole
  if (hasStart || hasCtp || hasLd) {
    const panel = el('div', { display: 'flex', gap: '8px', alignItems: 'stretch', flexShrink: '0' })
    const box = (label, value, bg) => {
      const b = el('div', {
        background: bg, border: `1px solid ${SC.line}`, borderRadius: '8px',
        padding: '5px 10px', minWidth: '78px', textAlign: 'center', boxSizing: 'border-box',
      })
      b.appendChild(txt(label, {
        display: 'block', fontSize: '8px', fontWeight: '700', color: SC.forest,
        textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '3px',
      }))
      b.appendChild(txt(value, { display: 'block', fontSize: '13px', fontWeight: '800', color: SC.ink, letterSpacing: '0.02em' }))
      return b
    }
    if (hasStart) panel.appendChild(box('Starting hole', holeAssignStr ? `#${holeAssignStr}` : `#${startingHole}`, SC.green2))
    if (hasCtp)   panel.appendChild(box('Closest to the pin', ctpHoles.map(h => `#${h}`).join('  ·  '), SC.white))
    if (hasLd)    panel.appendChild(box('Long drive', `#${longDriveHole}`, SC.gold1))
    footer.appendChild(panel)
  }

  // ── Legend (right) ───────────────────────────────────────────────
  const legend = el('div', { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '14px', flexShrink: '0' })
  const legendItem = (dots, text) => {
    const item = el('div', { display: 'flex', alignItems: 'center', gap: '5px' })
    const dw = el('span', { display: 'inline-flex', gap: '2px', alignItems: 'center' })
    for (let i = 0; i < dots; i++) dw.appendChild(strokeDot())
    item.appendChild(dw)
    item.appendChild(txt(text, { fontSize: '10px', color: SC.muted, whiteSpace: 'nowrap' }))
    return item
  }
  legend.appendChild(legendItem(1, '= 1 handicap stroke'))
  legend.appendChild(legendItem(2, '= 2 strokes'))
  legend.appendChild(txt('Scorify Golf', { fontSize: '10px', fontWeight: '700', color: SC.forest, whiteSpace: 'nowrap' }))
  footer.appendChild(legend)

  card.appendChild(footer)
  return card
}

// ─── Score table ─────────────────────────────────────────────────
function buildTable({ course, parPerHole, strokeIndex, teesToShow, players, longDriveHole, startingHole, playerRowH = 40 }) {
  const tbl = document.createElement('table')
  tbl.style.cssText = `
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 10px;
    font-family: ${SC.font};
    flex-shrink: 0;
  `

  // Colgroup — label + 18 holes + 7 equal-width special cols (OUT/INIT/IN/TOT/HCP/NET/PUTTS)
  const cg = document.createElement('colgroup')
  const colDefs = [
    SC_COL_LABEL,
    ...Array(9).fill(COL_HOLE),   // H1-9
    COL_HOLE,                      // OUT
    COL_HOLE,                      // INIT
    ...Array(9).fill(COL_HOLE),   // H10-18
    COL_HOLE, COL_HOLE,            // IN, TOT
    COL_HOLE, COL_HOLE, COL_HOLE, // HCP, NET, PUTTS
  ]
  colDefs.forEach(w => {
    const c = document.createElement('col')
    c.style.width = w + 'px'
    cg.appendChild(c)
  })
  tbl.appendChild(cg)

  // Column indexes: 0 label, 1-9 holes, 10 OUT, 11 INIT, 12-20 holes, 21 IN, 22 TOT, 23 HCP, 24 NET, 25 PUTTS
  const INIT_COL = 11

  function mkTd(content, opts = {}) {
    const {
      bg = SC.white, color = SC.ink, bold = false, align = 'center',
      fontSize = '10px', height = SC_INFO_ROW, weight,
    } = opts
    const td = document.createElement('td')
    td.style.cssText = `
      height: ${height}px;
      text-align: ${align};
      vertical-align: middle;
      background: ${bg};
      color: ${color};
      font-weight: ${weight ?? (bold ? '700' : '400')};
      font-size: ${fontSize};
      border: 1px solid ${SC.line};
      padding: 0 2px;
      white-space: nowrap;
      overflow: hidden;
      box-sizing: border-box;
      line-height: 1;
    `
    td.textContent = String(content ?? '')
    return td
  }

  // Finishing touches per row: the 1.5px forest rules either side of INIT, and under S.I.
  function finishRow(tr, { ruleBelow = false } = {}) {
    ;[...tr.children].forEach((td, i) => {
      // Set on both neighbours too: in a collapsed table a tie with the grey grid line can go either way
      if (i === INIT_COL) { td.style.borderLeft = SC_RULE; td.style.borderRight = SC_RULE }
      if (i === INIT_COL - 1) td.style.borderRight = SC_RULE
      if (i === INIT_COL + 1) td.style.borderLeft = SC_RULE
      if (ruleBelow) td.style.borderBottom = SC_RULE
    })
    tbl.appendChild(tr)
  }

  // Hole tint for long drive / starting hole (kept from before, now in palette colours)
  function holeTint(h, base, playerRow = false) {
    if (longDriveHole === h) return playerRow ? SC.gold3 : SC.gold1
    if (startingHole === h)  return SC.green2
    return base
  }

  // ── Row: Hole numbers ────────────────────────────────────────────
  {
    const tr = document.createElement('tr')
    const head = (v, bg, color, opts = {}) => mkTd(v, { bg, color, bold: true, height: SC_HEAD_ROW, fontSize: '11px', ...opts })
    const label = head('Hole', SC.forest, SC.white, { align: 'left', fontSize: '9.5px' })
    label.style.paddingLeft = '8px'
    label.style.textTransform = 'uppercase'
    label.style.letterSpacing = '0.1em'
    tr.appendChild(label)
    for (let h = 1; h <= 9; h++) tr.appendChild(head(h, SC.forest, SC.white))
    tr.appendChild(head('OUT', SC.gold, SC.ink, { fontSize: '9.5px', weight: '800' }))
    tr.appendChild(head('INIT', SC.green1, SC.forest, { fontSize: '9px' }))
    for (let h = 10; h <= 18; h++) tr.appendChild(head(h, SC.forest, SC.white))
    tr.appendChild(head('IN', SC.gold, SC.ink, { fontSize: '9.5px', weight: '800' }))
    tr.appendChild(head('TOT', SC.gold, SC.ink, { fontSize: '9.5px', weight: '800' }))
    tr.appendChild(head('HCP', SC.green1, SC.forest, { fontSize: '9px' }))
    tr.appendChild(head('NET', SC.green1, SC.forest, { fontSize: '9px' }))
    tr.appendChild(head('PUTTS', SC.green1, SC.forest, { fontSize: '9px' }))
    finishRow(tr)
  }

  // ── Info rows (tee yardage · PAR · S.I.) ─────────────────────────
  function infoRow({ labelEl, holes, out, inVal, tot, color = SC.ink, bold = false, sumBg = SC.gold2, ruleBelow = false }) {
    const tr = document.createElement('tr')
    const label = mkTd('', { bg: SC.paper, align: 'left' })
    label.style.paddingLeft = '8px'
    label.appendChild(labelEl)
    tr.appendChild(label)
    for (let h = 1; h <= 9; h++)  tr.appendChild(mkTd(holes[h - 1] ?? '', { bg: holeTint(h, SC.paper), color, bold }))
    tr.appendChild(mkTd(out ?? '', { bg: sumBg, color: SC.ink, bold: true }))
    tr.appendChild(mkTd('', { bg: SC.green2 }))
    for (let h = 10; h <= 18; h++) tr.appendChild(mkTd(holes[h - 1] ?? '', { bg: holeTint(h, SC.paper), color, bold }))
    tr.appendChild(mkTd(inVal ?? '', { bg: sumBg, color: SC.ink, bold: true }))
    tr.appendChild(mkTd(tot ?? '', { bg: sumBg, color: SC.ink, bold: true }))
    tr.appendChild(mkTd('', { bg: SC.green2 }))
    tr.appendChild(mkTd('', { bg: SC.paper }))
    tr.appendChild(mkTd('', { bg: SC.paper }))
    finishRow(tr, { ruleBelow })
  }

  teesToShow.forEach(tee => {
    const yds   = tee.yardage ?? []
    const front = yds.slice(0, 9).reduce((a, b) => a + (b || 0), 0)
    const back  = yds.slice(9, 18).reduce((a, b) => a + (b || 0), 0)
    const ratingSlope = (tee.rating && tee.slope) ? ` ${tee.rating}/${tee.slope}` : ''
    const labelEl = el('span', { display: 'inline-flex', alignItems: 'center', gap: '5px' })
    labelEl.appendChild(teeDot(tee.color, 7))
    labelEl.appendChild(txt(`${tee.name}${ratingSlope}`, { fontSize: '8.5px', fontWeight: '600', color: SC.ink2 }))
    infoRow({
      labelEl,
      holes: Array.from({ length: 18 }, (_, i) => yds[i] || ''),
      out: front || '', inVal: back || '', tot: (front + back) || '',
    })
  })

  const fPar = parPerHole.slice(0, 9).reduce((a, b) => a + b, 0)
  const bPar = parPerHole.slice(9).reduce((a, b) => a + b, 0)
  infoRow({
    labelEl: txt('PAR', { fontSize: '9px', fontWeight: '800', color: SC.ink, letterSpacing: '0.06em' }),
    holes: parPerHole, out: fPar, inVal: bPar, tot: fPar + bPar, bold: true,
  })

  infoRow({
    labelEl: txt('S.I.', { fontSize: '9px', fontWeight: '700', color: SC.muted, letterSpacing: '0.06em' }),
    holes: strokeIndex, out: '', inVal: '', tot: '', color: SC.muted, sumBg: SC.gold1, ruleBelow: true,
  })

  // ── Player rows ──────────────────────────────────────────────────
  const slots = [...players]
  while (slots.length < 4) slots.push(null)

  slots.slice(0, 4).forEach((ep, i) => {
    const firstName = ep?.player?.first_name ?? ''
    const lastName  = ep?.player?.last_name  ?? ''
    const flight    = ep?.flight ?? null
    const ch        = ep?.course_handicap ?? null
    const playerSis = ep ? getStrokeIndexForTee(course, ep.tee) : strokeIndex

    let nameLabel
    if (ep) {
      const abbr = firstName ? `${firstName[0]}. ${lastName}` : lastName
      nameLabel  = flight ? `${abbr} (${flight})` : abbr
    } else {
      nameLabel = `Player ${i + 1}`
    }
    const initials = ep ? `${firstName?.[0] ?? ''}${lastName?.[0] ?? ''}`.toUpperCase() : ''

    const H = playerRowH
    const tr = document.createElement('tr')
    const label = mkTd(nameLabel, {
      align: 'left', height: H, fontSize: '12.5px',
      color: ep ? SC.ink : SC.muted, weight: ep ? '700' : '400',
    })
    label.style.paddingLeft = '8px'
    label.style.textOverflow = 'ellipsis'
    tr.appendChild(label)

    const scoreCell = h => {
      const strokes = (ep && ch !== null) ? getStrokesOnHole(ch, playerSis[h - 1]) : 0
      const td = mkTd('', { bg: holeTint(h, SC.white, true), height: H })
      td.style.position = 'relative'
      if (strokes > 0) {
        const dotWrap = el('span', { position: 'absolute', top: '3px', right: '3px', display: 'flex', gap: '2px', alignItems: 'center' })
        for (let k = 0; k < Math.min(strokes, 2); k++) dotWrap.appendChild(strokeDot())
        td.appendChild(dotWrap)
      }
      return td
    }

    for (let h = 1; h <= 9; h++) tr.appendChild(scoreCell(h))
    tr.appendChild(mkTd('', { bg: SC.gold3, bold: true, height: H }))
    tr.appendChild(mkTd(initials, { bg: SC.green2, color: SC.forest, bold: true, height: H, fontSize: '11px' }))
    for (let h = 10; h <= 18; h++) tr.appendChild(scoreCell(h))
    tr.appendChild(mkTd('', { bg: SC.gold3, bold: true, height: H }))
    tr.appendChild(mkTd('', { bg: SC.gold3, bold: true, height: H }))
    tr.appendChild(mkTd(ch !== null ? ch : '', { bg: SC.green2, color: SC.forest, weight: '800', height: H, fontSize: '13px' }))
    tr.appendChild(mkTd('', { height: H }))
    tr.appendChild(mkTd('', { height: H }))
    finishRow(tr)
  })

  return tbl
}

// ═══════════════════════════════════════════════════════════════════
// ExportMatchPlayCardsButton — blank match play tracking cards (PNG)
// One page per GROUP (all matchups sharing a group_number are combined
// onto a single card), printed twice (top/bottom) — mirrors the Tee
// Sheet's "2 copies per page" pattern, just at the group level instead
// of the pairing level, to avoid excess printouts.
// ═══════════════════════════════════════════════════════════════════
export function ExportMatchPlayCardsButton({ event, eventPlayers, course }) {
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(null)
  const containerRef = useRef(null)

  async function handleExport() {
    setExportError(null)
    if (!course) { setExportError('No course loaded — cannot export.'); return }
    setExporting(true)
    try {
      const { data: storedPairings } = await supabase
        .from('match_pairings')
        .select('*')
        .eq('event_id', event.id)
        .order('match_number')

      const playerMap = Object.fromEntries(eventPlayers.map(ep => [ep.player_id, ep]))
      const groupMap = {} // groupNumber -> [{ playerA, playerB, matchNumber }]
      let n = 1
      if (storedPairings && storedPairings.length > 0) {
        for (const p of storedPairings) {
          const playerA = playerMap[p.player_a_id]
          const playerB = playerMap[p.player_b_id]
          if (!playerA || !playerB) continue
          const g = playerA.group_number ?? playerB.group_number ?? 0
          if (!groupMap[g]) groupMap[g] = []
          groupMap[g].push({ playerA, playerB, matchNumber: p.match_number ?? n })
          n++
        }
      } else {
        const groups = {}
        for (const ep of eventPlayers) {
          const g = ep.group_number ?? 0
          if (!groups[g]) groups[g] = []
          groups[g].push(ep)
        }
        for (const [g, members] of Object.entries(groups)) {
          for (const { playerA, playerB } of buildPairings(members)) {
            if (!groupMap[g]) groupMap[g] = []
            groupMap[g].push({ playerA, playerB, matchNumber: n++ })
          }
        }
      }

      const groupEntries = Object.entries(groupMap)
      if (groupEntries.length === 0) {
        setExportError('No match play pairings found — assign groups or set up pairings first.')
        setExporting(false)
        return
      }

      for (const [groupNumber, pairs] of groupEntries) {
        const node = containerRef.current
        if (!node) continue
        node.innerHTML = ''

        const pageEl = buildMatchPage({ event, course, groupNumber, pairs })
        node.appendChild(pageEl)

        await new Promise(r => setTimeout(r, 80))

        const dataUrl = await toPng(pageEl, {
          pixelRatio: 3,
          cacheBust: true,
          backgroundColor: '#ffffff',
          width: PAGE_W,
          height: PAGE_H,
        })

        const leaguePart = (event.league?.name ?? 'league').replace(/[^a-z0-9]/gi, '_').toLowerCase()
        const eventPart  = (event.name ?? `event_${event.event_number}`).replace(/[^a-z0-9]/gi, '_').toLowerCase()
        downloadPng(dataUrl, `matchplay_${leaguePart}_${eventPart}_group${groupNumber}.png`)
        await new Promise(r => setTimeout(r, 250))
      }
    } catch (err) {
      console.error('Match play card export failed:', err)
      setExportError(err?.message ?? 'Export failed — check console for details.')
    } finally {
      if (containerRef.current) containerRef.current.innerHTML = ''
      setExporting(false)
    }
  }

  return (
    <>
      <ActionButton icon="download" onClick={handleExport} loading={exporting}>
        {exporting ? 'Exporting…' : 'Download'}
      </ActionButton>
      {exportError && (
        <p style={{ marginTop: 6, fontSize: 12, color: '#dc2626' }}>{exportError}</p>
      )}
      <div
        ref={containerRef}
        style={{ position: 'fixed', top: -99999, left: -99999, pointerEvents: 'none', zIndex: -1 }}
      />
    </>
  )
}

// ─── Page: same group card printed twice (top/bottom), like the Tee Sheet ──
function buildMatchPage({ event, course, groupNumber, pairs }) {
  const page = el('div', {
    width: PAGE_W + 'px', height: PAGE_H + 'px',
    background: '#ffffff',
    display: 'flex', flexDirection: 'column',
    padding: PAD + 'px',
    boxSizing: 'border-box',
    fontFamily: 'Manrope, sans-serif',
  })
  const opts = { event, course, groupNumber, pairs }
  page.appendChild(buildMatchCard(opts))
  page.appendChild(buildCutLine())
  page.appendChild(buildMatchCard(opts))
  return page
}

// ─── Card: HOLE/PAR/S.I. (shared) + all of the group's matchups stacked ──
// Kept intentionally sparse — full event/course/org details already live
// on the primary Tee Sheet card, so this one only carries what's unique
// to match play tracking.
function buildMatchCard({ course, groupNumber, pairs }) {
  const parPerHole  = course.par_per_hole  ?? []
  const strokeIndex = course.stroke_index  ?? []

  const matches = pairs.map(pair => {
    const chA = matchCH(pair.playerA) ?? 0
    const chB = matchCH(pair.playerB) ?? 0
    const baseline = Math.min(chA, chB)
    const relA = Math.max(0, chA - baseline)
    const relB = Math.max(0, chB - baseline)
    const nameA = `${pair.playerA.player?.first_name ?? ''} ${pair.playerA.player?.last_name ?? ''}`.trim()
    const nameB = `${pair.playerB.player?.first_name ?? ''} ${pair.playerB.player?.last_name ?? ''}`.trim()
    return { matchNumber: pair.matchNumber, nameA, nameB, chA, chB, relA, relB }
  })

  const card = el('div', {
    width: CARD_W + 'px',
    height: CARD_H + 'px',
    border: '2px solid ' + GREEN,
    borderRadius: '6px',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    flexShrink: '0',
  })

  // ── Header — one line, minimal ───────────────────────────────────
  const header = el('div', {
    background: GREEN,
    padding: '5px 10px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: '0',
  })
  header.appendChild(txt(`Group ${groupNumber} \u00b7 Match Play`, {
    color: GOLD, fontSize: '13px', fontWeight: '700', letterSpacing: '0.02em',
  }))
  header.appendChild(txt(
    matches.length > 1 ? `${matches.length} Matches` : `Match ${matches[0]?.matchNumber ?? 1}`,
    { color: '#ffffff', fontSize: '10px', fontWeight: '600' }
  ))
  card.appendChild(header)

  // ── Score table — shared HOLE/PAR/S.I. + one block per matchup ──
  card.appendChild(buildMatchTable({ parPerHole, strokeIndex, matches }))

  // ── Footer — short legend only ───────────────────────────────────
  const footer = el('div', {
    padding: '3px 10px',
    background: GRAY_BG,
    borderTop: '2px solid ' + GREEN,
    flexShrink: '0',
  })
  footer.appendChild(txt(
    'RESULT: winner\u2019s initial each hole (\u2014 = halve).  STATUS: running score (e.g. 2\u2191, AS, 1\u2193, Dormie 2).',
    { fontSize: '9px', color: '#6b7280' }
  ))
  card.appendChild(footer)

  return card
}

// ─── Match play score table — HOLE/PAR/S.I. (shared) + per-matchup blocks
// of 2 player rows + RESULT + STATUS. Each subsequent matchup is set off
// with a thicker top border so it reads as a distinct block. ──
function buildMatchTable({ parPerHole, strokeIndex, matches }) {
  const tbl = document.createElement('table')
  tbl.style.cssText = `
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 10px;
    font-family: Manrope, sans-serif;
    flex: 1;
  `

  // Colgroup — label + 18 holes + OUT/IN/TOT/Holes Won
  const cg = document.createElement('colgroup')
  const colDefs = [
    COL_LABEL,
    ...Array(9).fill(COL_HOLE),   // H1-9
    COL_HOLE,                      // OUT
    ...Array(9).fill(COL_HOLE),   // H10-18
    COL_HOLE, COL_HOLE,            // IN, TOT
    COL_HOLE + 20,                  // Holes Won (wider to fit the label)
  ]
  colDefs.forEach(w => {
    const c = document.createElement('col')
    c.style.width = w + 'px'
    cg.appendChild(c)
  })
  tbl.appendChild(cg)

  function mkTd(content, opts = {}) {
    const {
      bg = '#ffffff', color = '#111827', bold = false,
      align = 'center', fontSize = '10px', border = true,
    } = opts
    const td = document.createElement('td')
    td.style.cssText = `
      height: ${CELL_H}px;
      text-align: ${align};
      vertical-align: middle;
      background: ${bg};
      color: ${color};
      font-weight: ${bold ? '700' : '400'};
      font-size: ${fontSize};
      border: ${border ? `1px solid ${BORDER}` : 'none'};
      padding: 0 2px;
      white-space: nowrap;
      overflow: hidden;
      box-sizing: border-box;
    `
    td.textContent = String(content ?? '')
    return td
  }

  function mkLabel(content, opts = {}) {
    const td = mkTd(content, { bg: GRAY_BG, color: '#374151', bold: true, align: 'left', fontSize: '9px', ...opts })
    td.style.paddingLeft = '5px'
    return td
  }

  // Blank writable cell (RESULT / STATUS rows) — dashed border hints "write here"
  function mkWriteCell(opts = {}) {
    const td = mkTd('', { bg: '#fffdf5', ...opts })
    td.style.border = `1px dashed ${BORDER}`
    return td
  }

  // Score cell with optional match play stroke dots (relative handicap)
  function mkScoreCell(strokes) {
    const td = mkTd('', { bg: 'transparent' })
    td.style.position = 'relative'
    if (strokes > 0) {
      const dotWrap = document.createElement('span')
      dotWrap.style.cssText = 'position: absolute; top: 2px; right: 2px; display: flex; gap: 1px; align-items: center;'
      for (let i = 0; i < Math.min(strokes, 2); i++) {
        const dot = document.createElement('span')
        dot.style.cssText = 'display: inline-block; width: 4px; height: 4px; border-radius: 50%; background: #9a5b13;'
        dotWrap.appendChild(dot)
      }
      td.appendChild(dotWrap)
    }
    return td
  }

  // ── HOLE header row ────────────────────────────────────────────
  const headerRow = document.createElement('tr')
  headerRow.appendChild(mkLabel('HOLE', { bg: GREEN, color: '#ffffff' }))
  for (let h = 1; h <= 9; h++) headerRow.appendChild(mkTd(h, { bg: GREEN, color: '#ffffff', bold: true }))
  headerRow.appendChild(mkTd('OUT', { bg: GOLD, color: '#1a1a1a', bold: true }))
  for (let h = 10; h <= 18; h++) headerRow.appendChild(mkTd(h, { bg: GREEN, color: '#ffffff', bold: true }))
  headerRow.appendChild(mkTd('IN',  { bg: GOLD, color: '#1a1a1a', bold: true }))
  headerRow.appendChild(mkTd('TOT', { bg: GOLD, color: '#1a1a1a', bold: true }))
  headerRow.appendChild(mkTd('Holes Won',  { bg: GOLD, color: '#1a1a1a', bold: true, fontSize: '8px' }))
  tbl.appendChild(headerRow)

  // ── PAR row ────────────────────────────────────────────────────
  const fPar = parPerHole.slice(0, 9).reduce((a, b) => a + b, 0)
  const bPar = parPerHole.slice(9, 18).reduce((a, b) => a + b, 0)
  const parRow = document.createElement('tr')
  parRow.appendChild(mkLabel('PAR'))
  parPerHole.slice(0, 9).forEach(v => parRow.appendChild(mkTd(v, { bg: GRAY_BG, color: '#374151', bold: true })))
  parRow.appendChild(mkTd(fPar, { bg: '#e0e0dc', bold: true }))
  parPerHole.slice(9, 18).forEach(v => parRow.appendChild(mkTd(v, { bg: GRAY_BG, color: '#374151', bold: true })))
  parRow.appendChild(mkTd(bPar,        { bg: '#e0e0dc', bold: true }))
  parRow.appendChild(mkTd(fPar + bPar, { bg: '#e0e0dc', bold: true }))
  parRow.appendChild(mkTd('', { bg: '#e0e0dc' }))
  tbl.appendChild(parRow)

  // ── S.I. row ───────────────────────────────────────────────────
  const siRow = document.createElement('tr')
  siRow.appendChild(mkLabel('S.I.', { bg: '#efefed', color: '#6b7280' }))
  strokeIndex.slice(0, 9).forEach(v => siRow.appendChild(mkTd(v, { bg: '#efefed', color: '#6b7280' })))
  siRow.appendChild(mkTd('', { bg: '#efefed' }))
  strokeIndex.slice(9, 18).forEach(v => siRow.appendChild(mkTd(v, { bg: '#efefed', color: '#6b7280' })))
  siRow.appendChild(mkTd('', { bg: '#efefed' }))
  siRow.appendChild(mkTd('', { bg: '#efefed' }))
  siRow.appendChild(mkTd('', { bg: '#efefed' }))
  tbl.appendChild(siRow)

  // ── One block per matchup: 2 player rows + RESULT + STATUS ────────
  matches.forEach((m, idx) => {
    const divider = idx > 0 ? `2px solid ${GREEN}` : null

    ;[{ name: m.nameA, ch: m.chA, rel: m.relA }, { name: m.nameB, ch: m.chB, rel: m.relB }].forEach((p, pi) => {
      const tr = document.createElement('tr')
      const cells = []
      // Only the player getting strokes (rel > 0) shows the stroke count in parens —
      // the lower-handicap player in the pairing plays off scratch, so no parens.
      const nameLabel = p.rel > 0 ? `${p.name || 'Player'} (${p.rel})` : (p.name || 'Player')
      cells.push(mkLabel(nameLabel, { bg: 'transparent', color: '#111827' }))
      for (let h = 1; h <= 9; h++) cells.push(mkScoreCell(getStrokesOnHole(p.rel, strokeIndex[h - 1])))
      cells.push(mkTd('', { bg: 'transparent', bold: true }))
      for (let h = 10; h <= 18; h++) cells.push(mkScoreCell(getStrokesOnHole(p.rel, strokeIndex[h - 1])))
      cells.push(mkTd('', { bg: 'transparent', bold: true }))
      cells.push(mkTd('', { bg: 'transparent', bold: true }))
      cells.push(mkWriteCell({ color: '#9a5b13', bold: true }))
      if (divider && pi === 0) cells.forEach(c => { c.style.borderTop = divider })
      cells.forEach(c => tr.appendChild(c))
      tbl.appendChild(tr)
    })

    // HOLE RESULT row — blank cell per hole to mark the winner's initial
    const resultRow = document.createElement('tr')
    resultRow.appendChild(mkLabel('HOLE RESULT', { bg: '#fef3e2', color: '#9a5b13' }))
    for (let h = 1; h <= 9; h++) resultRow.appendChild(mkWriteCell())
    resultRow.appendChild(mkTd('', { bg: '#fef3e2' }))
    for (let h = 10; h <= 18; h++) resultRow.appendChild(mkWriteCell())
    resultRow.appendChild(mkTd('', { bg: '#fef3e2' }))
    resultRow.appendChild(mkTd('', { bg: '#fef3e2' }))
    resultRow.appendChild(mkTd('', { bg: '#fef3e2' }))
    tbl.appendChild(resultRow)

    // MATCH STATUS row — blank cell per hole to track the running match score
    const statusRow = document.createElement('tr')
    statusRow.appendChild(mkLabel('MATCH STATUS', { bg: GRAY_BG, color: '#374151' }))
    for (let h = 1; h <= 9; h++) statusRow.appendChild(mkWriteCell())
    statusRow.appendChild(mkTd('', { bg: '#e8e8e4' }))
    for (let h = 10; h <= 18; h++) statusRow.appendChild(mkWriteCell())
    statusRow.appendChild(mkTd('', { bg: '#e8e8e4' }))
    statusRow.appendChild(mkTd('', { bg: '#e8e8e4' }))
    statusRow.appendChild(mkTd('', { bg: '#e8e8e4' }))
    tbl.appendChild(statusRow)
  })

  return tbl
}

// ─── Helpers ─────────────────────────────────────────────────────
function el(tag, styles = {}) {
  const e = document.createElement(tag)
  Object.assign(e.style, styles)
  return e
}

function txt(content, styles = {}) {
  const s = document.createElement('span')
  Object.assign(s.style, styles)
  s.textContent = content
  return s
}

/** Compute tee time string for a group (mirrors Schedule.jsx logic) */
function computeTeeTime(startTime, intervalMins, groupNum) {
  if (!startTime) return null
  const [h, m] = startTime.split(':').map(Number)
  const totalMins = h * 60 + m + (groupNum - 1) * intervalMins
  const hh = Math.floor(totalMins / 60) % 24
  const mm  = totalMins % 60
  const ampm = hh >= 12 ? 'PM' : 'AM'
  const hour12 = hh % 12 || 12
  return `${hour12}:${mm.toString().padStart(2, '0')} ${ampm}`
}

/** Convert hex color to rgba with given alpha (0-1) */
function hexWithAlpha(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

// ═══════════════════════════════════════════════════════════════════
// ExportHandicapButton — USGA Adjusted Scores PNG
// ═══════════════════════════════════════════════════════════════════

export function ExportHandicapButton({ event, eventPlayers, allScores, course, orgName, orgLogoUrl }) {
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(null)
  const containerRef = useRef(null)

  async function handleExport() {
    setExportError(null)
    if (!course) { setExportError('No course loaded.'); return }
    setExporting(true)
    try {
      let logoDataUrl = null
      if (orgLogoUrl) {
        try {
          const ctrl = new AbortController()
          const timer = setTimeout(() => ctrl.abort(), 4000)
          const resp = await fetch(orgLogoUrl, { signal: ctrl.signal })
          clearTimeout(timer)
          const blob = await resp.blob()
          logoDataUrl = await new Promise((res, rej) => {
            const reader = new FileReader()
            reader.onload = () => res(reader.result)
            reader.onerror = rej
            reader.readAsDataURL(blob)
          })
        } catch { logoDataUrl = null }
      }

      const node = containerRef.current
      if (!node) return
      node.innerHTML = ''
      const pageEl = buildHandicapCard({ event, eventPlayers, allScores, course, orgName, orgLogoUrl: logoDataUrl })
      node.appendChild(pageEl)

      await new Promise(r => setTimeout(r, 100))

      const dataUrl = await toPng(pageEl, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: '#f5f0e8',
      })

      const link = document.createElement('a')
      const evPart = (event.name ?? `event_${event.event_number}`).replace(/[^a-z0-9]/gi, '_').toLowerCase()
      downloadPng(dataUrl, `handicap_entry_${evPart}.png`)
    } catch (err) {
      console.error('Handicap export failed:', err)
      setExportError(err?.message ?? 'Export failed')
    } finally {
      if (containerRef.current) containerRef.current.innerHTML = ''
      setExporting(false)
    }
  }

  return (
    <>
      <ActionButton icon="download" onClick={handleExport} loading={exporting}>
        {exporting ? 'Exporting…' : 'Download'}
      </ActionButton>
      {exportError && <p style={{ marginTop: 6, fontSize: 12, color: '#dc2626' }}>{exportError}</p>}
      <div ref={containerRef} style={{ position: 'fixed', top: -99999, left: -99999, pointerEvents: 'none', zIndex: -1 }} />
    </>
  )
}

function buildHandicapCard({ event, eventPlayers, allScores, course, orgName, orgLogoUrl }) {
  const FONT = 'Manrope, sans-serif'
  const BONE = '#f5f0e8'
  const CAP_BG = '#fef9c3'  // yellow
  const CAP_COLOR = '#dc2626' // red

  const holes = course.holes ?? []
  const par = holes.map(h => h.par ?? 0)
  const si  = holes.map(h => h.stroke_index ?? h.handicap ?? 0)

  // Score map: player_id → { [hole_number]: gross }
  const scoreMap = {}
  for (const s of allScores) {
    if (!scoreMap[s.player_id]) scoreMap[s.player_id] = {}
    scoreMap[s.player_id][s.hole_number] = s.gross_score ?? s.score ?? null
  }

  const players = eventPlayers
    .filter(ep => !ep.is_guest)
    .sort((a, b) => {
      const fa = (a.flight ?? '').localeCompare(b.flight ?? '')
      if (fa !== 0) return fa
      return (a.adjusted_handicap_index ?? 999) - (b.adjusted_handicap_index ?? 999)
    })

  const eventDate = event.event_date
    ? new Date(event.event_date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    : ''

  // Table layout — wide enough to fit 18 hole cols
  const W = 1300
  const PAD_CARD = 24
  const TH_BG = GREEN
  const TH_COLOR = '#ffffff'
  const FIXED_COL = 44  // CH, Adj F9, Adj B9, Adj Total, Adjustments
  const HOLE_W = 34

  const wrap = el('div', {
    width: `${W}px`, fontFamily: FONT,
    background: BONE, padding: `${PAD_CARD}px`,
    boxSizing: 'border-box',
  })

  // ── Header ───────────────────────────────────────────────────────
  const hdr = el('div', {
    display: 'flex', alignItems: 'center', gap: '16px',
    marginBottom: '20px', paddingBottom: '16px',
    borderBottom: `3px solid ${GOLD}`,
  })
  if (orgLogoUrl) {
    const logo = document.createElement('img')
    logo.src = orgLogoUrl
    Object.assign(logo.style, { width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover', flexShrink: '0' })
    hdr.appendChild(logo)
  }
  const hdrText = el('div', { flex: '1' })
  hdrText.appendChild(txt(orgName ?? event.league?.name ?? '', {
    display: 'block', fontSize: '12px', fontWeight: '700',
    color: GOLD, textTransform: 'uppercase', letterSpacing: '0.06em',
  }))
  hdrText.appendChild(txt(event.name ?? `Event #${event.event_number}`, {
    display: 'block', fontSize: '20px', fontWeight: '800', color: GREEN, lineHeight: '1.15',
  }))
  hdrText.appendChild(txt(`Handicap Entry · Adjusted Scores · ${eventDate}`, {
    display: 'block', fontSize: '11px', color: '#6b7280', marginTop: '2px',
  }))
  hdr.appendChild(hdrText)
  wrap.appendChild(hdr)

  // ── Table ─────────────────────────────────────────────────────────
  const tbl = document.createElement('table')
  Object.assign(tbl.style, {
    width: '100%', borderCollapse: 'collapse', fontSize: '11px', tableLayout: 'fixed',
  })

  // colgroup
  const cg = document.createElement('colgroup')
  // Player col
  const cPlayer = document.createElement('col')
  cPlayer.style.width = '130px'
  cg.appendChild(cPlayer)
  // Flight
  const cFlight = document.createElement('col')
  cFlight.style.width = '38px'
  cg.appendChild(cFlight)
  // CH
  const cCH = document.createElement('col')
  cCH.style.width = `${FIXED_COL}px`
  cg.appendChild(cCH)
  // H1-H18
  for (let h = 0; h < 18; h++) {
    const c = document.createElement('col')
    c.style.width = `${HOLE_W}px`
    cg.appendChild(c)
  }
  // Adj F9, B9, Total
  for (let i = 0; i < 3; i++) {
    const c = document.createElement('col')
    c.style.width = `${FIXED_COL + 4}px`
    cg.appendChild(c)
  }
  // Adjustments
  const cAdj = document.createElement('col')
  cAdj.style.width = '110px'
  cg.appendChild(cAdj)
  tbl.appendChild(cg)

  const thead = document.createElement('thead')

  function thCell(text, styles = {}) {
    const td = document.createElement('th')
    Object.assign(td.style, {
      background: TH_BG, color: TH_COLOR,
      padding: '5px 3px', fontWeight: '700',
      textAlign: 'center', fontSize: '10px',
      border: '1px solid #145230',
      ...styles,
    })
    td.textContent = text
    return td
  }

  // Row 1: header labels
  const hRow = document.createElement('tr')
  hRow.appendChild(thCell('Player', { textAlign: 'left', padding: '5px 6px' }))
  hRow.appendChild(thCell('Flt'))
  hRow.appendChild(thCell('CH'))
  for (let h = 1; h <= 18; h++) hRow.appendChild(thCell(String(h)))
  hRow.appendChild(thCell('F9'))
  hRow.appendChild(thCell('B9'))
  hRow.appendChild(thCell('Tot'))
  hRow.appendChild(thCell('Adjustments', { textAlign: 'left', padding: '5px 6px' }))
  thead.appendChild(hRow)

  // Row 2: Par
  const parRow = document.createElement('tr')
  parRow.appendChild(thCell('Par', { textAlign: 'left', padding: '5px 6px', background: hexWithAlpha(GREEN, 0.7) }))
  parRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.7) }))
  parRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.7) }))
  par.forEach(p => parRow.appendChild(thCell(String(p), { background: hexWithAlpha(GREEN, 0.7) })))
  parRow.appendChild(thCell(String(par.slice(0, 9).reduce((a, b) => a + b, 0)), { background: hexWithAlpha(GREEN, 0.7) }))
  parRow.appendChild(thCell(String(par.slice(9).reduce((a, b) => a + b, 0)), { background: hexWithAlpha(GREEN, 0.7) }))
  parRow.appendChild(thCell(String(par.reduce((a, b) => a + b, 0)), { background: hexWithAlpha(GREEN, 0.7) }))
  parRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.7) }))
  thead.appendChild(parRow)

  // Row 3: SI
  const siRow = document.createElement('tr')
  siRow.appendChild(thCell('S.I.', { textAlign: 'left', padding: '5px 6px', background: hexWithAlpha(GREEN, 0.5) }))
  siRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.5) }))
  siRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.5) }))
  si.forEach(s => siRow.appendChild(thCell(String(s), { background: hexWithAlpha(GREEN, 0.5) })))
  siRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.5) }))
  siRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.5) }))
  siRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.5) }))
  siRow.appendChild(thCell('', { background: hexWithAlpha(GREEN, 0.5) }))
  thead.appendChild(siRow)

  tbl.appendChild(thead)
  const tbody = document.createElement('tbody')

  players.forEach((ep, rowIdx) => {
    const ch = ep.course_handicap ?? ep.adjusted_handicap_index ?? 0
    const scores = scoreMap[ep.player_id] ?? {}
    const pName = `${ep.player?.first_name ?? ''} ${ep.player?.last_name ?? ''}`.trim() || '—'
    const flight = ep.flight ?? '—'
    const rowBg = rowIdx % 2 === 0 ? '#ffffff' : '#f9fafb'

    const adjScores = []
    const cappedHoles = [] // { holeNum, gross, adj }

    for (let h = 0; h < 18; h++) {
      const gross = scores[h + 1] ?? null
      if (gross === null) { adjScores.push(null); continue }
      const strokes = getStrokesOnHole(ch, si[h])
      const cap = par[h] + 2 + strokes
      const adj = Math.min(gross, cap)
      adjScores.push(adj)
      if (adj < gross) cappedHoles.push({ holeNum: h + 1, gross, adj })
    }

    const adjF9  = adjScores.slice(0, 9).reduce((sum, v) => sum + (v ?? 0), 0)
    const adjB9  = adjScores.slice(9).reduce((sum, v) => sum + (v ?? 0), 0)
    const adjTot = adjF9 + adjB9
    const adjNotes = cappedHoles.map(c => `H${c.holeNum}:${c.gross}→${c.adj}`).join(', ')

    const tr = document.createElement('tr')

    function td(text, styles = {}) {
      const cell = document.createElement('td')
      Object.assign(cell.style, {
        padding: '4px 3px', textAlign: 'center',
        border: '1px solid #e5e7eb',
        background: rowBg,
        fontSize: '11px', color: '#111827',
        ...styles,
      })
      cell.textContent = text
      return cell
    }

    tr.appendChild(td(pName, { textAlign: 'left', padding: '4px 6px', fontWeight: '600' }))
    tr.appendChild(td(flight))
    tr.appendChild(td(String(ch), { fontWeight: '700', color: GREEN }))

    adjScores.forEach((adj, h) => {
      const gross = scores[h + 1] ?? null
      const isCapped = gross !== null && adj !== null && adj < gross
      tr.appendChild(td(adj !== null ? String(adj) : '—', {
        background: isCapped ? CAP_BG : rowBg,
        color: isCapped ? CAP_COLOR : '#111827',
        fontWeight: isCapped ? '700' : '400',
      }))
    })

    const hasAllF9 = adjScores.slice(0, 9).every(v => v !== null)
    const hasAllB9 = adjScores.slice(9).every(v => v !== null)
    tr.appendChild(td(hasAllF9 ? String(adjF9) : '—', { fontWeight: '700', background: hexWithAlpha(GREEN, 0.07) }))
    tr.appendChild(td(hasAllB9 ? String(adjB9) : '—', { fontWeight: '700', background: hexWithAlpha(GREEN, 0.07) }))
    tr.appendChild(td(hasAllF9 && hasAllB9 ? String(adjTot) : '—', { fontWeight: '800', color: GREEN, background: hexWithAlpha(GREEN, 0.1) }))
    tr.appendChild(td(adjNotes || '—', { textAlign: 'left', padding: '4px 6px', fontSize: '10px', color: '#6b7280' }))

    tbody.appendChild(tr)
  })

  tbl.appendChild(tbody)
  wrap.appendChild(tbl)

  // ── Legend + Footer ──────────────────────────────────────────────
  const legend = el('div', { marginTop: '12px', display: 'flex', gap: '20px', alignItems: 'center' })
  const capSwatch = el('span', {
    display: 'inline-block', width: '14px', height: '14px',
    background: CAP_BG, border: `1px solid ${CAP_COLOR}`,
    borderRadius: '3px', verticalAlign: 'middle', marginRight: '5px',
  })
  const capLegend = el('span', { fontSize: '10px', color: '#6b7280' })
  capLegend.textContent = 'Capped score (USGA ESC adjustment applied)'
  legend.appendChild(capSwatch)
  legend.appendChild(capLegend)

  const spacer = el('div', { flex: '1' })
  legend.appendChild(spacer)
  legend.appendChild(txt('Powered by Scorify Golf', { fontSize: '10px', color: '#9ca3af' }))
  wrap.appendChild(legend)

  return wrap
}
