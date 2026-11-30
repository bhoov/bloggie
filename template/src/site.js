// Site-wide constants used by the layouts and the home page.
export const site = {
  title: 'My blog',
  // The deployed site's address, for a host other than GitHub Pages; leave it blank, and the deploy workflow
  // gives the GitHub Pages address (bloggie/lib/site-url.js).
  url: '',
  // A link to the site this blog belongs to, shown before the blog's title on every page; for a blog that is one
  // part of a personal site. Optional: delete it, or set it to null, for a blog that stands alone.
  // home: { href: 'https://example.com/', label: 'Your Name' },
  author: 'Your Name',
  description: 'Interactive essays by Your Name.',
  lede: 'Interactive essays with live figures, and a talk deck for each.',
}

// "18 September 2026" and "2026-09-18" for a front-matter date.
export const longDate = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const isoDate = (date) => new Date(date).toISOString().slice(0, 10)
