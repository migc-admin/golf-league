// Page-level JSON-LD for pages that aren't articles or product pages (FAQ, blog
// index, author, help, roadmap, legal). Every page passes its own <title> as
// `title`, so `headline` always equals the page title. The site-wide
// Organization node lives in index.html; this links to it by @id.
import { SITE } from './author'

export const ORG_ID = `${SITE}/#organization`

/**
 * @param {object} p
 * @param {string} p.title         exact text of the page's <title>
 * @param {string} p.path          path, e.g. '/faq'
 * @param {string} [p.description] the page's meta description
 * @param {string} [p.type]        schema.org type (WebPage, FAQPage, ProfilePage, CollectionPage…)
 * @param {string} [p.dateModified]  ISO date the page says it was last updated
 * @param {string} [p.datePublished] ISO date
 * @param {object} [p.extra]       more properties (mainEntity, hasPart…)
 */
export function webPageLd({ title, path, description, type = 'WebPage', dateModified, datePublished, extra = {} }) {
  const url = `${SITE}${path === '/' ? '/' : path}`
  return {
    '@context': 'https://schema.org',
    '@type': type,
    '@id': `${url}#webpage`,
    url,
    name: title,
    headline: title,
    ...(description ? { description } : {}),
    mainEntityOfPage: url,
    inLanguage: 'en-US',
    isPartOf: { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'Scorify Golf' },
    publisher: { '@id': ORG_ID },
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
    ...extra,
  }
}

/** `<script type="application/ld+json">` contents. */
export const ldJson = obj => JSON.stringify(obj)
