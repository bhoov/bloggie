// Under `npm run dev`, each slide of a deck is a module of its own, so that an edit compiles only the slides it changed.
//
// A deck stays one file, src/pages/posts/<slug>/slides.mdx. When Vite loads it, this plugin gives Astro the deck as a
// short MDX page with the deck's front matter, an import of each slide, and a tag for each, with the slide's place:
//
//   import Part0 from './slides.mdx.part-3f9c0e12ab.slides.mdx'      (a module that exists only here, named by its text)
//   <template data-deck-modules="34"></template>                 (the deck was drawn this way: deck-modules.test.js)
//   <Part0 deckIndex={0} />
//
// Each slide's module holds the deck's imports and exports, then that one slide, and is named by a hash of that text.
// Its place in the deck comes in as a prop (slide-headings.js, Slide.astro), so a slide's module stays the same when
// the slide moves, or when slides are added or removed before it. When slides.mdx changes, Vite compiles the short page
// again, which imports the modules of slides whose text is new; the others are compiled already. A slide
// module's positions are moved to slides.mdx by the line its slide starts at (jump/annotate.js). The deck's plugins (slide-headings.js, jump/annotate.js) read in deck-parts.js which deck and
// slide a module is, so that a slide module renders as it would in the whole deck.
//
// `npm run build` compiles the whole deck as one module, as before. If slides.mdx does not parse, the plugin leaves it
// to Astro, which reports the error.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { cutDeck, renderVersion } from '../editor/source.js'
import { deckParts } from './deck-parts.js'

const isDeck = (id) => !id.includes('?') && basename(id) === 'slides.mdx' && id.includes('/src/pages/')
const PART = /^(.*\/slides\.mdx)\.part-[0-9a-f]+\.slides\.mdx$/
const hashOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 10)
const FRONT = /^﻿?(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(\r?\n|$)/

// The short page and the slide modules of the deck at `file`, as its text is now.
function split(file) {
  const source = readFileSync(file, 'utf8')
  const { esm, slides } = cutDeck(source)
  const lineOf = (offset) => source.slice(0, offset).split('\n').length
  const seen = new Map() // a slide written twice: each copy is a module of its own, with its own lines
  const parts = slides.map(({ start, end, sawTitle }, index) => {
    const head = esm.filter(([s]) => s < start || s >= end).map(([s, e]) => source.slice(s, e)).join('\n')
    const text = `${head}\n\n${source.slice(start, end)}\n`
    // the line of the slide's module that its slide starts at, against the line of slides.mdx
    const line = lineOf(start) - (head ? head.split('\n').length + 2 : 3)
    const key = `${sawTitle}\n${text}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
    const hash = hashOf(`${seen.get(key)}\n${key}`)
    return { id: `${file}.part-${hash}.slides.mdx`, hash, text, index, sawTitle, line }
  })
  const front = FRONT.exec(source)?.[0] ?? ''
  // <template data-deck-modules>: the page was drawn this way (deck-modules.test.js)
  const page = `${front}\n${parts.map((p) => `import Part${p.index} from './${basename(p.id)}'`).join('\n')}\n\n<template data-deck-modules="${parts.length}"></template>\n${parts.map((p) => `<Part${p.index} deckIndex={${p.index}} />`).join('\n')}\n`
  return { source, parts, page }
}

function register(file, deck) {
  deckParts.set(file, { version: renderVersion(deck.source) })
  for (const p of deck.parts) deckParts.set(p.id, { deck: file, hash: p.hash, sawTitle: p.sawTitle, line: p.line, source: deck.source })
}

export default function deckModules() {
  const decks = new Map() // deck path -> its split (above)
  const load = (file) => {
    try {
      const deck = split(file)
      decks.set(file, deck)
      register(file, deck)
      return deck
    } catch {
      decks.delete(file)
      deckParts.delete(file)
      return null
    }
  }
  return {
    name: 'bloggie:deck-modules',
    apply: 'serve',
    enforce: 'pre',
    resolveId(source, importer) {
      if (importer && isDeck(importer) && /^\.\/slides\.mdx\.part-[0-9a-f]+\.slides\.mdx$/.test(source)) return `${importer}.${source.slice('./slides.mdx.'.length)}`
    },
    load(id) {      if (isDeck(id)) return load(id)?.page ?? null
      const deck = PART.exec(id)?.[1]
      if (!deck) return
      const parts = (decks.get(deck) ?? load(deck))?.parts ?? []
      return parts.find((p) => p.id === id)?.text ?? ''
    },
  }
}
