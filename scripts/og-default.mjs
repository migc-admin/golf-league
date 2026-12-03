// Draws the site-wide link-preview image, public/og/scorify-default.png (1200×630).
//   npm run og:default
// Layout follows the design export (design-ref og-default.png). The leaderboard uses
// made-up players who are not on any Scorify roster; change SAMPLE_ROWS to swap them.
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ImageResponse } from '@vercel/og'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}public/og/scorify-default.png`

const FOREST = '#1F5135'
const GOLD = '#C9962B'
const LIGHT_GOLD = '#E9C46A'
const GREEN_TINT = '#E3EEE6'
const ROW_TINT = '#EEF4F0'
const LINE = '#ECEAE3'
const FOOT = '#FAF9F6'
const MUTED = '#5F5E5A'
const INK = '#1C1C1A'

const SAMPLE_ROWS = [
  { pos: '1',  name: 'Graham W.', sub: 'Net 70 · Flight A', score: '−2', leader: true },
  { pos: '2',  name: 'Theo K.',   sub: 'Net 72 · Flight A', score: 'E' },
  { pos: 'T3', name: 'Wes B.',    sub: 'Net 74 · Flight B', score: '+2' },
]

function h(type, style, ...children) {
  const kids = children.flat().filter(c => c !== null && c !== undefined && c !== false)
  const props = { style }
  if (kids.length === 1) props.children = kids[0]
  else if (kids.length > 1) props.children = kids
  return { type, props }
}

// Dot grid on the right edge; a few gold and lighter dots, as in the design
const GOLD_DOTS = new Set(['0,1', '3,2', '3,5', '3,8', '0,10', '3,11'])
const BRIGHT_DOTS = new Set(['1,0', '2,1', '1,9', '2,10', '1,11'])
function dots() {
  const els = []
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 12; row++) {
      const key = `${col},${row}`
      const background = GOLD_DOTS.has(key) ? 'rgba(201,150,43,0.72)' : BRIGHT_DOTS.has(key) ? 'rgba(227,238,230,0.16)' : 'rgba(227,238,230,0.08)'
      els.push(h('div', { position: 'absolute', left: 990 + col * 52, top: 22 + row * 52, width: 28, height: 28, borderRadius: 14, background }))
    }
  }
  return els
}

function row(r, last) {
  return h('div', { display: 'flex', alignItems: 'center', height: 77, padding: '0 22px', background: r.leader ? ROW_TINT : '#FFFFFF', borderBottom: last ? 'none' : `1px solid ${LINE}`, borderLeft: r.leader ? `5px solid ${FOREST}` : '5px solid transparent' },
    h('div', { display: 'flex', width: 52, color: MUTED, fontSize: 20, fontWeight: 700 }, r.pos),
    h('div', { display: 'flex', flexDirection: 'column', flexGrow: 1 },
      h('div', { display: 'flex', color: INK, fontSize: 23, fontWeight: 800, letterSpacing: -0.3 }, r.name),
      h('div', { display: 'flex', marginTop: 2, color: MUTED, fontSize: 16, fontWeight: 400 }, r.sub),
    ),
    h('div', { display: 'flex', color: r.score.startsWith('+') ? INK : FOREST, fontSize: 35, fontWeight: 800, letterSpacing: -1 }, r.score),
  )
}

function chip(label) {
  return h('div', { display: 'flex', alignItems: 'center', height: 32, padding: '0 10px', marginRight: 8, borderRadius: 6, background: GREEN_TINT, color: FOREST, fontSize: 15, fontWeight: 700 }, label)
}

const badge = `data:image/png;base64,${readFileSync(`${root}public/og/scorify-badge.png`).toString('base64')}`
const badgeEl = h('img', { width: 104, height: 104 })
badgeEl.props.src = badge

const element = h('div', { display: 'flex', position: 'relative', width: 1200, height: 630, background: FOREST, fontFamily: 'Inter' },
  ...dots(),
  // Left column
  h('div', { display: 'flex', flexDirection: 'column', position: 'absolute', left: 72, top: 62, width: 600, height: 520 },
    h('div', { display: 'flex', alignItems: 'center' },
      badgeEl,
      h('div', { display: 'flex', marginLeft: 22, color: LIGHT_GOLD, fontSize: 24, fontWeight: 800, letterSpacing: 4 }, 'SCORIFY GOLF'),
    ),
    h('div', { display: 'flex', marginTop: 36, width: 560, color: '#FFFFFF', fontSize: 62, fontWeight: 800, letterSpacing: -2.4, lineHeight: 1.08 }, 'Run your golf league from tee sheet to payout.'),
    h('div', { display: 'flex', marginTop: 22, width: 560, color: GREEN_TINT, fontSize: 26, fontWeight: 400, lineHeight: 1.35 }, 'Live scoring, leaderboards, side games and payouts. Built for phones.'),
    h('div', { display: 'flex', alignItems: 'center', marginTop: 'auto' },
      h('div', { display: 'flex', width: 40, height: 4, borderRadius: 2, background: GOLD }),
      h('div', { display: 'flex', marginLeft: 12, color: LIGHT_GOLD, fontSize: 23, fontWeight: 700 }, 'scorifygolf.com'),
    ),
  ),
  // Leaderboard card
  h('div', { display: 'flex', flexDirection: 'column', position: 'absolute', left: 720, top: 96, width: 400, borderRadius: 24, overflow: 'hidden', background: '#FFFFFF', boxShadow: '0 20px 50px rgba(0,0,0,0.28)' },
    h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 61, padding: '0 22px', borderBottom: `1px solid ${LINE}` },
      h('div', { display: 'flex', color: MUTED, fontSize: 15, fontWeight: 800, letterSpacing: 2 }, 'LEADERBOARD'),
      h('div', { display: 'flex', alignItems: 'center', height: 26, padding: '0 11px', borderRadius: 13, background: GREEN_TINT, color: FOREST, fontSize: 14, fontWeight: 700 },
        h('div', { display: 'flex', width: 7, height: 7, borderRadius: 4, background: FOREST, marginRight: 6 }), 'Final'),
    ),
    ...SAMPLE_ROWS.map((r, i) => row(r, i === SAMPLE_ROWS.length - 1)),
    h('div', { display: 'flex', padding: '12px 22px', background: FOOT, borderTop: `1px solid ${LINE}` }, chip('Skins'), chip('Low putts'), chip('Payouts')),
  ),
)

const font = w => readFileSync(`${root}public/og/fonts/inter-${w}.woff`)
const res = new ImageResponse(element, {
  width: 1200, height: 630,
  fonts: [400, 700, 800].map(w => ({ name: 'Inter', data: font(w), weight: w, style: 'normal' })),
})
writeFileSync(out, Buffer.from(await res.arrayBuffer()))
console.log(`og/scorify-default.png: ${Math.round(statSync(out).size / 1024)} KB`)
