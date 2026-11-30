// A fast check that the Astro and @astrojs/mdx versions in use still let the dev server compile a deck one slide at a
// time (deck-modules.js), and that the deck drawn that way is the deck. It runs `npm run dev` on a small blog made from
// bloggie/template, with a deck written for the test, and reads the page: no browser, no build. About ten seconds; the
// first run also pre-bundles the figures' dependencies, into a folder kept for later runs.
//
// What an Astro update could break, and what fails here then:
//   - @astrojs/mdx compiles the text Vite loads for a .mdx module (the plugin's short page and slide modules), not the
//     file on disk                                                     -> the page has no <template data-deck-modules>
//   - a slide module's imports resolve from the deck's folder         -> the page does not render
//   - a slide module gets the deck's props (deckIndex)                -> the editor's ids are not the outline's
//   - a slide module compiles again when its slide changes            -> a save does not reach the page
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { outline } from '../editor/source.js'

const engine = fileURLToPath(new URL('..', import.meta.url))
const modules = join(process.cwd(), 'node_modules') // the blog's, where the engine is node_modules/bloggie
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const deck = (word) => `---
layout: '@bloggie/layouts/Slides.astro'
title: Deck modules
---

import facts from './facts.json'

# The Title

A byline

## A Text Slide

<Box style="translate: 10px 20px" inner="strong { color: red }">
Some **${word}** words, and {facts.answer}.
</Box>

- one
- two

# A Divider

## A Text Slide

<Box style="translate: 10px 20px" inner="strong { color: red }">
Some **${word}** words, and {facts.answer}.
</Box>

- one
- two
`

// A blog of the template's site files, a copy of the engine under test (Astro compiles only the files inside the blog)
// and the blog's packages. Kept between runs, since the pre-bundled dependencies in its node_modules/.vite are what make
// later runs fast; the engine and the deck are written anew.
function makeBlog() {
  const blog = join(tmpdir(), `bloggie-deck-modules-test-${process.getuid?.() ?? 'user'}`)
  rmSync(join(blog, 'bloggie'), { recursive: true, force: true })
  cpSync(engine, join(blog, 'bloggie'), { recursive: true, filter: (path) => !/\/(e2e\/report|template\/src\/pages)(\/|$)/.test(path) })
  mkdirSync(join(blog, 'node_modules'), { recursive: true })
  for (const name of readdirSync(modules)) {
    if (name === '.vite') continue
    const link = join(blog, 'node_modules', name)
    if (name === 'bloggie') rmSync(link, { force: true })
    if (!existsSync(link)) symlinkSync(name === 'bloggie' ? '../bloggie' : join(modules, name), link)
  }
  // In Bloggie's own repository the engine is the folder itself, not an installed package.
  if (!existsSync(join(blog, 'node_modules/bloggie'))) symlinkSync('../bloggie', join(blog, 'node_modules/bloggie'))
  cpSync(join(engine, 'template/astro.config.mjs'), join(blog, 'astro.config.mjs'))
  writeFileSync(join(blog, 'package.json'), '{ "name": "deck-modules-test", "private": true, "type": "module" }\n')
  for (const name of ['site.js', 'roles.js', 'references.json', 'styles']) cpSync(join(engine, 'template/src', name), join(blog, 'src', name), { recursive: true })
  const post = join(blog, 'src/pages/posts/deck')
  rmSync(join(blog, 'src/pages'), { recursive: true, force: true })
  mkdirSync(post, { recursive: true })
  writeFileSync(join(post, 'facts.json'), '{ "answer": 42 }\n')
  return { blog, file: join(post, 'slides.mdx') }
}

async function startDev(blog) {
  const port = 5000 + Math.floor(Math.random() * 900)
  const dev = spawn(process.execPath, [join(modules, 'astro/bin/astro.mjs'), 'dev', '--ignore-lock', '--host', '127.0.0.1', '--port', String(port)], { cwd: blog, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  for (const stream of [dev.stdout, dev.stderr]) stream.on('data', (chunk) => { log += chunk })
  const origin = `http://127.0.0.1:${port}`
  for (let i = 0; i < 300; i++) {
    try { if ((await fetch(origin + '/')).status) return { dev, origin, log: () => log } } catch {}
    await sleep(100)
  }
  dev.kill()
  throw new Error(`the dev server did not start:\n${log.slice(-800)}`)
}

test('the dev server compiles a deck one slide at a time, and draws the deck as it is', { timeout: 120000 }, async () => {
  const { blog, file } = makeBlog()
  writeFileSync(file, deck('bold'))
  const { dev, origin, log } = await startDev(blog)
  try {
    const page = async () => {
      const response = await fetch(`${origin}/posts/deck/slides/`, { cache: 'no-store' })
      return { status: response.status, html: await response.text() }
    }
    let { status, html } = await page()
    assert.equal(status, 200, log().slice(-800))
    assert.match(html, /<template data-deck-modules="4"[\s>]/, 'the deck was not compiled one slide at a time')

    // Each slide, as the whole deck would draw it: its kind (the first # a title slide, a later one a divider), the
    // editor's ids from the deck's outline, and its own text and imports.
    const sections = html.split(/<section class="slide /).slice(1)
    assert.deepEqual(sections.map((s) => s.split('"')[0]), ['title-slide', 'text', 'divider', 'text'])
    const want = outline(deck('bold')).slides.flatMap((s, i) => [`${i}/t`, ...s.blocks])
    const ids = [...html.matchAll(/data-edit="([^"]+)"/g)].map((m) => m[1])
    assert.deepEqual([...new Set(ids)].sort(), [...new Set(want)].sort())
    assert.ok(!html.includes('data-edit="@/'), 'a block id has no slide number')
    assert.match(html, /Some <strong[^>]*>bold<\/strong> words, and 42\./)
    // The two copies of one slide are modules of their own, and their boxes' ids differ.
    const boxes = [...html.matchAll(/ id="(slide-box-[^"]+)"/g)].map((m) => m[1])
    assert.equal(boxes.length, 2)
    assert.equal(new Set(boxes).size, 2)
    // Jump to source: a block's position is its line in slides.mdx.
    const line = deck('bold').split('\n').findIndex((l) => l.startsWith('- one')) + 1
    assert.match(html, new RegExp(`<ul[^>]*data-src="${line}:1-`))

    // A save of one slide reaches the page.
    writeFileSync(file, deck('bold').replace('## A Text Slide\n\n<Box', '## A Text Slide\n\nA new paragraph.\n\n<Box'))
    const end = Date.now() + 15000
    while (!(html = (await page()).html).includes('A new paragraph.') && Date.now() < end) await sleep(50)
    assert.ok(html.includes('A new paragraph.'), 'the save did not reach the page')
    assert.match(html, /<template data-deck-modules="4"[\s>]/)
    assert.equal(html.split(/<section class="slide /).length - 1, 4)
  } finally {
    dev.kill()
  }
})
