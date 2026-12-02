// Page-level JSON-LD on the non-article public pages: rendered the way the
// prerender build does, each page must carry a node whose headline equals the
// page's <title> and whose url/mainEntityOfPage equal its canonical URL.
import { describe, it, expect } from 'vitest'
import { render } from '../entry-server'

const PAGES = ['/faq', '/blog', '/author/kevin-vargas', '/help', '/roadmap', '/refund-policy', '/privacy', '/terms']

const decode = s => s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&quot;/g, '"')

function parse(path) {
  const { head } = render(path)
  const title = decode(head.match(/<title[^>]*>([^<]*)<\/title>/)[1])
  const canonical = head.match(/rel="canonical" href="([^"]+)"/)[1]
  const nodes = [...head.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap(m => { const d = JSON.parse(m[1]); return Array.isArray(d) ? d : [d] })
  return { title, canonical, nodes }
}

describe('page-level JSON-LD', () => {
  it.each(PAGES)('%s has a page node with headline = <title> and the canonical url', path => {
    const { title, canonical, nodes } = parse(path)
    const page = nodes.find(n => n.headline)
    expect(page, 'no node with a headline').toBeTruthy()
    expect(page['@context']).toBe('https://schema.org')
    expect(page.headline).toBe(title)
    expect(page.url).toBe(canonical)
    expect(page.mainEntityOfPage).toBe(canonical)
    expect(page.publisher['@id']).toBe('https://www.scorifygolf.com/#organization')
  })

  it('lists every blog post on the blog index', async () => {
    const { BLOG_POSTS } = await import('./blogPosts')
    const blog = parse('/blog').nodes.find(n => n['@type'] === 'CollectionPage')
    expect(blog.mainEntity.blogPost).toHaveLength(BLOG_POSTS.length)
  })

  it('keeps the FAQ questions on the FAQ page', () => {
    const faq = parse('/faq').nodes.find(n => n['@type'] === 'FAQPage')
    expect(faq.mainEntity.length).toBeGreaterThan(10)
  })
})
