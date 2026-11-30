// The slide editor's dev-server half (an Astro integration). Under `npm run dev` it
//   - marks each slide block with its id (setMarkBlocks, bloggie/lib/slide-headings.js), and
//   - answers the editor (client.js) at /__slide-editor: it reads and writes the deck's slides.mdx
//     with the edits in source.js, and keeps an undo history per file while the server runs.
// `npm run build` does neither, so a built page has no markers and no editor.
//
// The editor's writes do not reload the page, so the full reload Astro sends for such a write is
// dropped: for a change of CSS the page has drawn it already, and for any other change the page
// swaps in the slides and blocks that changed (patch.js). This server renders the page itself, waits
// for the render of the new text, and sends the page only the HTML of the slides that changed, cut at
// the comments Slide.astro marks each slide with; the page fetches its whole render only if that fails.
// A save from another editor reloads the page as usual.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setMarkBlocks } from '../lib/slide-headings.js'
import { EditError, applyEdit, copyBlocks, outline, readBlock } from './source.js'
import { align } from './patch.js'

const ENDPOINT = '/__slide-editor'
// The version of the requests and answers between the page (client.js) and this server. The dev
// server loads this file when it starts, but the page's code is new on every load: after a change
// here, the page tells the author to restart `npm run dev` rather than work with an older server.
export const PROTOCOL = 9
const HISTORY = 200 // undo steps kept per file

const version = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
// A change of CSS as the list of edits the page shows: a batch is its edits.
const flatten = (edit) => (!edit ? null : edit.type === 'batch' ? edit.edits : [edit])
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// The HTML of each slide of a rendered deck, by index: what lies between the comments that Slide.astro
// writes around a slide under the dev server.
const SLIDE_MARK = /<!--(\/?)se-slide (\d+)-->/g
function cutSlides(html) {
  const slides = []
  const starts = new Map()
  for (const m of html.matchAll(SLIDE_MARK)) {
    const i = Number(m[2])
    if (!m[1]) starts.set(i, m.index + m[0].length)
    else if (starts.has(i)) slides[i] = html.slice(starts.get(i), m.index)
  }
  return slides
}

export default function slideEditor() {
  let root = ''
  const quiet = new Map() // file -> { content, until }: a write whose page reload is dropped
  let dropReloadsUntil = 0
  const histories = new Map() // file -> { undo: [...], redo: [...] }
  let devServer = null

  // The slides the page draws again after a write (patch.js reconcile: those changed and those new), from this
  // server's own render of `page` (the deck's path), once it renders the text of `after`. Null when the page has
  // to fetch its whole render instead.
  async function changedSlides(page, before, after) {
    const origin = devServer?.resolvedUrls?.local?.[0]
    if (!origin || typeof page !== 'string' || !/^\/(?![/\\])/.test(page)) return null
    const url = new URL(page, origin)
    if (url.origin !== new URL(origin).origin) return null
    const wanted = align(before.slides.map((s) => s.hash), after.slides.map((s) => s.hash)).filter(({ op }) => op === 'change' || op === 'insert').map(({ b }) => b)
    const end = Date.now() + 8000
    try {
      while (Date.now() < end) {
        const html = await (await fetch(url, { headers: { 'cache-control': 'no-store' } })).text()
        if (/data-edit-version="([^"]+)"/.exec(html)?.[1] === after.render) {
          const slides = cutSlides(html)
          if (slides.length !== after.slides.length || wanted.some((b) => slides[b] == null)) return null
          const transition = /<main class="deck"[^>]*?\sdata-transition="([^"]*)"/.exec(html)?.[1] ?? 'none'
          return { count: slides.length, transition, slides: Object.fromEntries(wanted.map((b) => [b, slides[b]])) }
        }
        await sleep(40)
      }
    } catch {}
    return null
  }

  // The deck file a request names: an existing slides.mdx under src/pages.
  const deckFile = (path) => {
    const file = resolve(String(path ?? ''))
    if (!file.startsWith(resolve(root, 'src/pages') + sep) || !file.endsWith(`${sep}slides.mdx`)) throw new EditError(`${path} is not a deck under src/pages`)
    return file
  }

  // The editor's writes do not reload the page: it draws the change itself (client.js, patch.js).
  const write = (file, content) => {
    quiet.set(file, { content, until: Date.now() + 10000 })
    writeFileSync(file, content)
  }

  async function answer(body) {
    const file = deckFile(body.file)
    const source = readFileSync(file, 'utf8')
    const current = version(source)
    const history = histories.get(file) ?? { undo: [], redo: [] }
    histories.set(file, history)
    if (body.action === 'open') return { protocol: PROTOCOL, version: current, outline: outline(source), undo: history.undo.length, redo: history.redo.length }
    if (body.version !== current) return { status: 409, error: 'slides.mdx changed outside the editor; the page reloads to show it', reload: true, version: current }

    if (body.action === 'read') return { version: current, ...readBlock(source, body.id) }
    if (body.action === 'copy') return { version: current, texts: copyBlocks(source, body.ids) }

    if (body.action === 'edit') {
      const result = applyEdit(source, body.edit)
      if (result.unchanged) return { version: current, rerender: false }
      // A change of CSS the page has already drawn; any other change the page draws again from the
      // server's render (rerender), without a reload.
      const rerender = !!(result.reload || result.rerender || !result.inverse)
      write(file, result.source)
      history.undo.push({ before: source, after: result.source, rerender, undo: flatten(result.inverse), redo: result.inverse ? flatten(body.edit) : null })
      if (history.undo.length > HISTORY) history.undo.shift()
      history.redo.length = 0
      const next = outline(result.source)
      const fragments = rerender ? await changedSlides(body.page, outline(source), next) : null
      return { version: version(result.source), rerender, outline: next, fragments, id: result.id, pasted: result.pasted, slide: result.slide, undo: history.undo.length, redo: 0 }
    }

    if (body.action === 'undo' || body.action === 'redo') {
      const [from, to] = body.action === 'undo' ? [history.undo, history.redo] : [history.redo, history.undo]
      const step = from.at(-1)
      if (!step) return { version: current, rerender: false, nothing: true, undo: history.undo.length, redo: history.redo.length }
      // Each step is a pair of whole files; the file must be the one the step left.
      const expected = body.action === 'undo' ? step.after : step.before
      if (source !== expected) {
        history.undo.length = 0
        history.redo.length = 0
        return { status: 409, error: 'slides.mdx changed outside the editor, so the undo history is cleared', reload: true, version: current }
      }
      from.pop()
      to.push(step)
      const content = body.action === 'undo' ? step.before : step.after
      const apply = body.action === 'undo' ? step.undo : step.redo
      const rerender = step.rerender || !apply
      write(file, content)
      const next = outline(content)
      const fragments = rerender ? await changedSlides(body.page, outline(source), next) : null
      return { version: version(content), rerender, apply: rerender ? null : apply, outline: next, fragments, undo: history.undo.length, redo: history.redo.length }
    }
    throw new EditError(`unknown action "${body.action}"`)
  }

  return {
    name: 'slide-editor',
    hooks: {
      'astro:config:setup': ({ command, config, updateConfig }) => {
        setMarkBlocks(command === 'dev')
        if (command !== 'dev') return
        root = fileURLToPath(config.root)
        // Drop the page reload for a write of the editor's that changed only CSS. A hot update of
        // any other file, or of the deck with other content, cancels the drop.
        updateConfig({
          vite: {
            plugins: [{
              name: 'slide-editor:quiet-writes',
              hotUpdate: {
                order: 'pre',
                async handler({ file, read }) {
                  const entry = quiet.get(resolve(file))
                  if (!entry || entry.until < Date.now()) { dropReloadsUntil = 0; return }
                  dropReloadsUntil = (await read()) === entry.content ? Date.now() + 1000 : 0
                },
              },
            }],
          },
        })
      },
      'astro:server:setup': ({ server, logger }) => {
        devServer = server
        const send = server.ws.send.bind(server.ws)
        server.ws.send = (payload, ...rest) => {
          if (payload?.type === 'full-reload' && Date.now() < dropReloadsUntil) return
          return send(payload, ...rest)
        }
        server.middlewares.use(async (req, res, next) => {
          if (!(req.url ?? '').split('?')[0].endsWith(ENDPOINT)) return next()
          const reply = (status, data) => {
            res.statusCode = status
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify(data))
          }
          // Only this page's own requests: a POST of JSON from the same origin.
          if (req.method !== 'POST' || !/^application\/json\b/.test(req.headers['content-type'] ?? '')) return reply(405, { error: 'POST JSON only' })
          // A proxy or port forward in front of the dev server can rewrite Host, so the browser's own Sec-Fetch-Site
          // decides when it is present; the Origin-to-Host comparison is the fallback for browsers that do not send it.
          const site = req.headers['sec-fetch-site']
          const hosts = [req.headers.host, ...String(req.headers['x-forwarded-host'] ?? '').split(',').map((h) => h.trim())]
          const sameOrigin = site ? site === 'same-origin' : !req.headers.origin || hosts.includes(new URL(req.headers.origin).host)
          if (!sameOrigin) return reply(403, { error: 'wrong origin' })
          let raw = ''
          for await (const chunk of req) {
            raw += chunk
            if (raw.length > 1e6) return reply(413, { error: 'too large' })
          }
          try {
            const { status = 200, ...data } = await answer(JSON.parse(raw))
            reply(status, data)
          } catch (error) {
            if (error instanceof EditError) return reply(422, { error: error.message })
            logger.error(String(error.stack ?? error))
            reply(500, { error: String(error.message ?? error) })
          }
        })
      },
    },
  }
}
