// The event link-preview image (1200×630), as an element tree for @vercel/og (Satori).
// Layout follows design-ref og-event.png. Colors are the site palette; font is Inter.

const FOREST = '#1F5135'
const LIGHT_GOLD = '#E9C46A'
const GREEN_TINT = '#E3EEE6'
const PAGE = '#F4F3EE'
const BORDER = '#E4E2DA'
const CHIP = '#ECEAE3'
const BODY = '#4A4945'
const INK = '#1C1C1A'

// Satori takes React-style elements; this builds them without JSX.
function h(type, style, ...children) {
  const kids = children.flat().filter(c => c !== null && c !== undefined && c !== false)
  const props = { style }
  if (kids.length === 1) props.children = kids[0]
  else if (kids.length > 1) props.children = kids
  return { type, props }
}

const STATUS = {
  open:  { label: 'Registration open', bg: GREEN_TINT, color: FOREST },
  final: { label: 'Final',             bg: GREEN_TINT, color: FOREST },
  live:  { label: 'Live',              bg: GREEN_TINT, color: FOREST },
  sidegames: { label: 'Side game buy-ins', bg: GREEN_TINT, color: FOREST },
}

function pill(label, bg, color, dot) {
  return h('div', { display: 'flex', alignItems: 'center', height: 50, padding: '0 22px', borderRadius: 25, background: bg, color, fontSize: 24, fontWeight: 700 },
    dot ? h('div', { width: 10, height: 10, borderRadius: 5, background: color, marginRight: 12 }) : null,
    label,
  )
}

/**
 * @param card       eventCard(...).card
 * @param logo       league logo as a data URL (PNG/JPEG), or null for the initials circle
 * @param badge      Scorify badge as a data URL, or null
 */
export function eventImageElement(card, logo, badge) {
  const status = card.status ? STATUS[card.status] : null
  const titleSize = card.title.length > 44 ? 60 : 72

  const logoEl = logo
    ? h('img', { width: 96, height: 96, borderRadius: 48, objectFit: 'contain', background: '#FFFFFF', border: `2px solid ${BORDER}` })
    : h('div', { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 96, height: 96, borderRadius: 48, background: FOREST, color: LIGHT_GOLD, fontSize: card.initials.length > 3 ? 28 : 34, fontWeight: 800, letterSpacing: -1 }, card.initials)
  if (logo) logoEl.props.src = logo

  const badgeEl = badge ? h('img', { width: 64, height: 64 }) : null
  if (badgeEl) badgeEl.props.src = badge

  return h('div', { display: 'flex', flexDirection: 'column', width: 1200, height: 630, background: PAGE, fontFamily: 'Inter' },
    // Card
    h('div', { display: 'flex', flexDirection: 'column', margin: '48px 48px 0', height: 462, padding: '48px 56px', borderRadius: 28, background: '#FFFFFF', border: `2px solid ${BORDER}` },
      h('div', { display: 'flex', alignItems: 'center' },
        logoEl,
        h('div', { display: 'flex', marginLeft: 24, color: FOREST, fontSize: 22, fontWeight: 800, letterSpacing: 2.5, textTransform: 'uppercase', maxWidth: 860 }, card.eyebrow),
      ),
      h('div', { display: 'block', marginTop: 30, color: INK, fontSize: titleSize, fontWeight: 800, letterSpacing: -2.5, lineHeight: 1.05, lineClamp: 2 }, card.title),
      h('div', { display: 'flex', marginTop: 18, color: BODY, fontSize: 30, fontWeight: 400 }, card.meta),
      h('div', { display: 'flex', marginTop: 'auto' },
        status ? pill(status.label, status.bg, status.color, true) : null,
        card.format ? h('div', { display: 'flex', marginLeft: status ? 14 : 0 }, pill(card.format, CHIP, BODY, false)) : null,
      ),
    ),
    // Footer bar
    h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', height: 96, padding: '0 56px', background: FOREST },
      h('div', { display: 'flex', alignItems: 'center' },
        badgeEl,
        h('div', { display: 'flex', marginLeft: badgeEl ? 18 : 0, color: LIGHT_GOLD, fontSize: 24, fontWeight: 800, letterSpacing: 3 }, 'SCORIFY GOLF'),
      ),
      h('div', { display: 'flex', color: '#FFFFFF', fontSize: 28, fontWeight: 700 }, card.cta),
    ),
  )
}
