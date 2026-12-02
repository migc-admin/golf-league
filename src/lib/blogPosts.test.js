import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { BLOG_POSTS, getRelatedPosts, getHomepageGuides } from './blogPosts'
import { parseInlineLinks, inlineLinkHrefs } from './inlineLinks'

describe('blog post SEO fields', () => {
  it('has unique slugs', () => {
    expect(new Set(BLOG_POSTS.map(p => p.slug)).size).toBe(BLOG_POSTS.length)
  })

  it('keeps search titles within 60 characters and descriptions within 160', () => {
    for (const p of BLOG_POSTS) {
      expect(p.seoTitle, `${p.slug} seoTitle`).toBeTruthy()
      expect(p.seoTitle.length, `${p.slug} seoTitle length`).toBeLessThanOrEqual(60)
      expect(p.metaDescription, `${p.slug} metaDescription`).toBeTruthy()
      expect(p.metaDescription.length, `${p.slug} metaDescription length`).toBeLessThanOrEqual(160)
    }
  })
})

describe('getRelatedPosts', () => {
  it('returns three other posts, never the post itself', () => {
    for (const p of BLOG_POSTS) {
      const related = getRelatedPosts(p)
      expect(related).toHaveLength(3)
      expect(related.map(r => r.slug)).not.toContain(p.slug)
      expect(new Set(related.map(r => r.slug)).size).toBe(3)
    }
  })

  it('points every post at the handbook except the handbook itself', () => {
    const handbook = 'running-a-golf-league-commissioners-handbook'
    for (const p of BLOG_POSTS.filter(x => x.slug !== handbook)) {
      expect(getRelatedPosts(p).map(r => r.slug)).toContain(handbook)
    }
  })
})

describe('in-body links', () => {
  const textsOf = p => p.content.flatMap(b => [b.text, ...(b.items ?? [])]).filter(t => typeof t === 'string')
  const slugs = new Set(BLOG_POSTS.map(p => p.slug))

  it('only links to blog posts that exist, and never to the post itself', () => {
    for (const p of BLOG_POSTS) {
      for (const href of textsOf(p).flatMap(inlineLinkHrefs)) {
        if (!href.startsWith('/blog/')) continue
        const target = href.slice('/blog/'.length)
        expect(slugs.has(target), `${p.slug} links to missing ${href}`).toBe(true)
        expect(target, `${p.slug} links to itself`).not.toBe(p.slug)
      }
    }
  })

  it('gives every post at least two links from other posts', () => {
    const inbound = Object.fromEntries([...slugs].map(s => [s, 0]))
    for (const p of BLOG_POSTS) {
      for (const href of new Set(textsOf(p).flatMap(inlineLinkHrefs))) {
        const target = href.replace(/^\/blog\//, '')
        if (target in inbound) inbound[target]++
      }
    }
    for (const [slug, n] of Object.entries(inbound)) expect(n, `${slug} inbound links`).toBeGreaterThanOrEqual(2)
  })

  it('leaves no unparsed link markup behind', () => {
    for (const p of BLOG_POSTS) {
      for (const t of textsOf(p)) {
        const plain = parseInlineLinks(t).filter(s => !s.href).map(s => s.text).join('')
        expect(plain, p.slug).not.toMatch(/\]\(/)
      }
    }
  })
})

describe('parseInlineLinks', () => {
  it('splits text around links and keeps plain text intact', () => {
    expect(parseInlineLinks('See [the guide](/blog/x) now.')).toEqual([
      { text: 'See ' }, { text: 'the guide', href: '/blog/x' }, { text: ' now.' },
    ])
    expect(parseInlineLinks('No links (just parens).')).toEqual([{ text: 'No links (just parens).' }])
    expect(parseInlineLinks('[bad](javascript:alert(1))')).toEqual([{ text: '[bad](javascript:alert(1))' }])
  })
})

describe('getHomepageGuides', () => {
  it('features the handbook and lists the newest other posts', () => {
    const { featured, rest } = getHomepageGuides(6)
    expect(featured.slug).toBe('running-a-golf-league-commissioners-handbook')
    expect(rest).toHaveLength(6)
    expect(rest.map(p => p.slug)).not.toContain(featured.slug)
  })
})

describe('answer-first openings', () => {
  // [link text](/url) counts as its link text
  const words = t => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim().split(/\s+/).length

  it('opens every post with a direct answer of 40-60 words, before any heading', () => {
    for (const p of BLOG_POSTS) {
      const [first] = p.content
      expect(first.type, `${p.slug} first block`).toBe('p')
      const n = words(first.text)
      expect(n, `${p.slug} opening is ${n} words`).toBeGreaterThanOrEqual(40)
      expect(n, `${p.slug} opening is ${n} words`).toBeLessThanOrEqual(60)
    }
  })
})

describe('llms.txt', () => {
  it('lists every blog post', () => {
    const txt = readFileSync(new URL('../../public/llms.txt', import.meta.url), 'utf8')
    for (const p of BLOG_POSTS) expect(txt).toContain(`https://www.scorifygolf.com/blog/${p.slug}`)
  })
})
