// Renders each blog post the way the prerender build does and checks that the
// first <p> after the <h1> is the post's answer-first opening — not the
// category line or the byline — so crawlers and AI answer engines read the
// answer first.
import { describe, it, expect } from 'vitest'
import { render } from '../entry-server'
import { BLOG_POSTS } from '../lib/blogPosts'

const text = html => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

describe('blog post HTML', () => {
  it.each(BLOG_POSTS.map(p => [p.slug]))('%s puts the answer in the first paragraph after the title', slug => {
    const { html } = render(`/blog/${slug}`)
    const afterH1 = html.slice(html.indexOf('</h1>'))
    const firstP = afterH1.match(/<p\b[^>]*>([\s\S]*?)<\/p>/)
    expect(firstP).not.toBeNull()
    const words = text(firstP[1]).split(' ').length
    expect(words).toBeGreaterThanOrEqual(40)
    expect(words).toBeLessThanOrEqual(60)
  })
})
