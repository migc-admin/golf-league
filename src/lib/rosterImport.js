// Roster update from a CSV (Import → Players). Columns: Name, Email, Phone, GHIN.
// The Players page's Export file works too (its League and Events columns are ignored).
//
// Nothing already on file is overwritten:
//   - a player is matched by email, then GHIN number, then full name
//   - a blank cell never erases anything
//   - email, phone and GHIN are only filled in where the player has none yet;
//     if the file has a different value, the one on file is kept and the row says so
//   - anyone not matched is added as a new player
//
// Pure functions: the page loads the org's players, plans the import here, then applies it.

/** RFC 4180-style CSV: quoted fields, commas and quotes inside quotes, CRLF or LF. */
export function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  const s = String(text ?? '').replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(v => v.trim() !== ''))
}

const HEADER_KEYS = {
  name: ['name', 'full name', 'player', 'player name'],
  first: ['first', 'first name', 'first_name'],
  last: ['last', 'last name', 'last_name'],
  email: ['email', 'e-mail', 'email address'],
  phone: ['phone', 'phone number', 'mobile', 'cell'],
  ghin: ['ghin', 'ghin number', 'ghin_number', 'ghin #', 'ghin#'],
}

/** CSV text -> [{ line, first, last, email, phone, ghin }], plus which columns were found. */
export function readRosterCsv(text) {
  const [header = [], ...body] = parseCsv(text)
  const norm = h => h.trim().toLowerCase().replace(/\s+/g, ' ')
  const col = {}
  header.forEach((h, i) => {
    for (const [key, names] of Object.entries(HEADER_KEYS)) if (names.includes(norm(h)) && col[key] == null) col[key] = i
  })
  const get = (r, key) => (col[key] != null ? (r[col[key]] ?? '').trim() : '')
  const rows = body.map((r, i) => {
    let first = get(r, 'first'), last = get(r, 'last')
    if (!first && !last) {
      const parts = get(r, 'name').split(/\s+/).filter(Boolean)
      first = parts[0] ?? ''
      last = parts.slice(1).join(' ')
    }
    return { line: i + 2, first, last, email: get(r, 'email'), phone: get(r, 'phone'), ghin: get(r, 'ghin') }
  })
  return { rows, columns: Object.keys(col) }
}

const lower = v => (v ?? '').trim().toLowerCase()
const digits = v => (v ?? '').replace(/\D/g, '')
const fullName = p => lower(`${p.first_name ?? ''} ${p.last_name ?? ''}`).replace(/\s+/g, ' ')

// The three fields this import manages: file key -> players column, and how values compare
const FIELDS = [
  { key: 'email', column: 'email',       label: 'email', same: (a, b) => lower(a) === lower(b) },
  { key: 'phone', column: 'phone',       label: 'phone', same: (a, b) => digits(a) === digits(b) },
  { key: 'ghin',  column: 'ghin_number', label: 'GHIN',  same: (a, b) => digits(a) === digits(b) },
]

/**
 * Decide what each row does against the org's current players.
 * @returns [{ line, name, action: 'create'|'update'|'unchanged'|'error', playerId, changes, kept, message }]
 *   changes: { email?, phone?, ghin_number? } to write; kept: labels of fields left as they were
 */
export function planRosterImport(rows, players) {
  const pool = players.map(p => ({ ...p }))
  const plan = []
  for (const r of rows) {
    const name = `${r.first} ${r.last}`.trim()
    if (!r.first || !r.last) {
      plan.push({ line: r.line, name, action: 'error', message: 'Needs a first and last name', changes: {}, kept: [] })
      continue
    }
    const match =
      (r.email && pool.find(p => p.email && lower(p.email) === lower(r.email))) ||
      (digits(r.ghin) && pool.find(p => p.ghin_number && digits(p.ghin_number) === digits(r.ghin))) ||
      pool.find(p => fullName(p) === lower(name).replace(/\s+/g, ' '))

    if (!match) {
      const created = { id: null, first_name: r.first, last_name: r.last, email: r.email || null, phone: r.phone || null, ghin_number: r.ghin || null }
      pool.push(created) // a later duplicate row in the same file matches this one
      plan.push({ line: r.line, name, action: 'create', playerId: null, changes: { email: created.email, phone: created.phone, ghin_number: created.ghin_number }, kept: [], message: null, row: created })
      continue
    }

    const changes = {}, kept = []
    for (const f of FIELDS) {
      const incoming = r[f.key]
      if (!incoming) continue
      const current = match[f.column]
      if (!current) { changes[f.column] = incoming; match[f.column] = incoming }
      else if (!f.same(current, incoming)) kept.push(`${f.label} (on file: ${current})`)
    }
    plan.push({
      line: r.line, name: `${match.first_name} ${match.last_name}`, action: Object.keys(changes).length ? 'update' : 'unchanged',
      playerId: match.id, changes, kept, message: null, row: match.id ? null : match,
    })
  }
  return plan
}

/** One-line summary for the review table, e.g. "Adds phone, GHIN". */
export function describePlanRow(p) {
  if (p.action === 'error') return p.message
  if (p.action === 'create') return 'New player'
  const labels = { email: 'email', phone: 'phone', ghin_number: 'GHIN' }
  const added = Object.keys(p.changes).map(k => labels[k])
  const parts = []
  if (added.length) parts.push(`Adds ${added.join(', ')}`)
  if (p.kept.length) parts.push(`Kept existing ${p.kept.join(', ')}`)
  return parts.join(' · ') || 'Already up to date'
}
