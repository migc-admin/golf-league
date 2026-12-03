import { describe, it, expect } from 'vitest'
import { parseCsv, readRosterCsv, planRosterImport, describePlanRow } from './rosterImport'

describe('parseCsv', () => {
  it('handles quotes, commas inside quotes, doubled quotes and CRLF', () => {
    expect(parseCsv('"a","b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']])
  })
})

describe('readRosterCsv', () => {
  it('reads the template', () => {
    const { rows } = readRosterCsv('Name,Email,Phone,GHIN\nJohn Smith,john@example.com,555-123-4567,1234567')
    expect(rows[0]).toEqual({ line: 2, first: 'John', last: 'Smith', email: 'john@example.com', phone: '555-123-4567', ghin: '1234567' })
  })
  it('reads the Players page export and ignores its extra columns', () => {
    const csv = '"League","Name","Email","Phone","GHIN","Events"\r\n"Mulligan\'s Island","Mary Ann Lee","","(858) 555-0100","","4"'
    const { rows } = readRosterCsv(csv)
    expect(rows[0]).toMatchObject({ first: 'Mary', last: 'Ann Lee', email: '', phone: '(858) 555-0100', ghin: '' })
  })
  it('accepts separate first and last name columns', () => {
    const { rows } = readRosterCsv('first_name,last_name,email\nJohn,De La Cruz,j@x.com')
    expect(rows[0]).toMatchObject({ first: 'John', last: 'De La Cruz' })
  })
})

describe('planRosterImport', () => {
  const players = [
    { id: 'p1', first_name: 'John', last_name: 'Smith', email: 'john@example.com', phone: null, ghin_number: null },
    { id: 'p2', first_name: 'Mary Ann', last_name: 'Lee', email: null, phone: '858-555-0100', ghin_number: '1111111' },
  ]
  const row = (extra) => ({ line: 2, first: '', last: '', email: '', phone: '', ghin: '', ...extra })

  it('fills only empty fields and never erases with blanks', () => {
    const [p] = planRosterImport([row({ first: 'John', last: 'Smith', email: '', phone: '555-1234', ghin: '7654321' })], players)
    expect(p).toMatchObject({ action: 'update', playerId: 'p1', changes: { phone: '555-1234', ghin_number: '7654321' }, kept: [] })
  })
  it('keeps what is on file when the file has a different value', () => {
    const [p] = planRosterImport([row({ first: 'John', last: 'Smith', email: 'new@example.com' })], players)
    expect(p.action).toBe('unchanged')
    expect(p.kept).toEqual(['email (on file: john@example.com)'])
    expect(describePlanRow(p)).toBe('Kept existing email (on file: john@example.com)')
  })
  it('treats the same phone or GHIN written differently as the same value', () => {
    const [p] = planRosterImport([row({ first: 'Mary', last: 'Ann Lee', phone: '(858) 555-0100' })], players)
    expect(p).toMatchObject({ action: 'unchanged', kept: [] })
    expect(describePlanRow(p)).toBe('Already up to date')
  })
  it('matches by full name even when the first name has two words', () => {
    const [p] = planRosterImport([row({ first: 'Mary', last: 'Ann Lee', email: 'mary@example.com' })], players)
    expect(p).toMatchObject({ action: 'update', playerId: 'p2', changes: { email: 'mary@example.com' } })
  })
  it('matches by email or GHIN before name', () => {
    expect(planRosterImport([row({ first: 'Johnny', last: 'S', email: 'JOHN@example.com' })], players)[0].playerId).toBe('p1')
    expect(planRosterImport([row({ first: 'M', last: 'Lee', ghin: '1111111' })], players)[0].playerId).toBe('p2')
  })
  it('adds players it cannot match, once, even if the file lists them twice', () => {
    const plan = planRosterImport([row({ first: 'Graham', last: 'Wells', phone: '555' }), row({ line: 3, first: 'Graham', last: 'Wells', email: 'g@x.com' })], players)
    expect(plan.map(p => p.action)).toEqual(['create', 'update'])
    expect(plan[0].row.email).toBe('g@x.com') // the second row fills the new player's email
  })
  it('flags rows without a full name', () => {
    expect(planRosterImport([row({ first: 'Cher' })], players)[0]).toMatchObject({ action: 'error', message: 'Needs a first and last name' })
  })
})
