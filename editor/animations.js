// The slide editor's animation list (client.js): a column on the right, as in Google Slides, that lists the animations
// of the slide on the stage in the order they play, and changes them. An animation is a Box attribute of a block
// (lib/slide-headings.js): fadeIn="k" shows it at click k of its slide, fadeOut="k" hides it, and underline="k" draws the
// underline under the parts its math marks with \htmlClass{underline-part}{…} (lib/slides.js). Animations with the same
// click play together: in the list, "With previous".
//
//   + Fade in, + Fade out, + Underline   add that animation to the selected block, last (it replaces one of the same
//                                        kind the block has)
//   a row's name                         select its block; the pointer over a row outlines the block on the stage
//   On click / With previous             start a new click, or play with the animation above
//   ↑ ↓ ✕                                move the animation earlier or later, remove it
//   ▶ Play                               show the slide's clicks in turn, then every block again
//
// While editing, every block shows, whatever its animations, so that each can be selected and changed (editor.css).
// Each change renumbers the slide's animations 1, 2, … and writes them as one edit; the page draws it from the dev
// server's render. Steps of the older kinds (class="step", a [kind build=true] list, a table's build="…") play first, at
// clicks 1, 2, …; the list counts them but does not change them.

const EFFECTS = [
  { key: 'fadeIn', attr: 'data-fade-in', label: 'Fade in' },
  { key: 'fadeOut', attr: 'data-fade-out', label: 'Fade out' },
  { key: 'underline', attr: 'data-underline', label: 'Underline' },
]
const PLAY_STEP = 900 // ms between clicks in ▶ Play
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// `blocks()`: the blocks of the slide on the stage, titles left out; `selected()`: the selected blocks;
// `onEdit(edit)`: write an edit (source.js); `onSelect(el)`: select a block.
export function createAnimations({ activeSlide, activeIndex, blocks, selected, describe, onEdit, onSelect }) {
  const panel = document.createElement('aside')
  panel.className = 'se-anim'
  panel.setAttribute('aria-label', 'Animations')
  panel.innerHTML = `<div class="se-anim-head"><span>Animations</span><button type="button" data-act="play" title="Show the slide's clicks in turn">▶ Play</button></div>
    <div class="se-anim-add">${EFFECTS.map((e) => `<button type="button" data-add="${e.key}" title="${e.label} the selected block, after the slide's other animations">+ ${e.label}</button>`).join('')}</div>
    <ol class="se-anim-list"></ol>
    <p class="se-anim-note"></p>`
  const list = panel.querySelector('.se-anim-list')
  const note = panel.querySelector('.se-anim-note')
  let entries = [] // { el, id, key, k } in the order they play
  let signature = ''
  let hovered = null
  let playing = false

  // The slide's animations, in order: by click, then by the block's place on the slide.
  const read = () => {
    const out = []
    blocks().forEach((el, order) => EFFECTS.forEach((effect, e) => {
      const k = Number(el.getAttribute(effect.attr))
      if (Number.isInteger(k) && k > 0) out.push({ el, id: el.dataset.edit, key: effect.key, k, order, e })
    }))
    return out.sort((a, b) => a.k - b.k || a.order - b.order || a.e - b.e)
  }
  // Steps of the older kinds: each `step` element, or a run of them with one data-step-group (lib/slides.js).
  const legacySteps = (slide) => {
    let n = 0
    let group = null
    for (const el of slide?.querySelectorAll('.step') ?? []) {
      if (!el.dataset.stepGroup || el.dataset.stepGroup !== group) n++
      group = el.dataset.stepGroup ?? null
    }
    return n
  }

  // A list of { id, key, withPrevious } as the slide's animations: renumbered 1, 2, …, and written as one edit for the
  // blocks whose attributes change.
  function commit(order) {
    let k = 0
    const next = new Map()
    order.forEach((a, i) => {
      if (i === 0 || !a.withPrevious) k++
      if (!next.has(a.id)) next.set(a.id, {})
      next.get(a.id)[a.key] = String(k)
    })
    const ids = new Set([...entries.map((e) => e.id), ...order.map((a) => a.id)])
    const edits = []
    for (const id of ids) {
      const want = next.get(id) ?? {}
      const set = Object.fromEntries(EFFECTS.map((e) => [e.key, want[e.key] ?? null]))
      const now = Object.fromEntries(EFFECTS.map((e) => [e.key, entries.find((x) => x.id === id && x.key === e.key)?.k.toString() ?? null]))
      if (EFFECTS.some((e) => set[e.key] !== now[e.key])) edits.push({ type: 'animation', id, set })
    }
    if (edits.length) onEdit(edits.length === 1 ? edits[0] : { type: 'batch', edits })
  }
  const current = () => entries.map((e, i) => ({ id: e.id, key: e.key, withPrevious: i > 0 && e.k === entries[i - 1].k }))

  function name(el) {
    // The text the slide shows: a copy without KaTeX's MathML, whose annotation holds the TeX.
    const copy = el.cloneNode(true)
    copy.querySelectorAll('.katex-mathml, annotation, style, script, aside.notes').forEach((x) => x.remove())
    const text = (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
    const kind = describe(el)
    return text && kind !== 'Equation' && kind !== 'Figure' ? `${kind} · “${text.length > 28 ? `${text.slice(0, 27)}…` : text}”` : kind
  }

  function render() {
    const slide = activeSlide()
    const one = selected().length === 1 && blocks().includes(selected()[0]) ? selected()[0] : null
    panel.querySelectorAll('[data-add]').forEach((b) => { b.disabled = !one })
    panel.querySelector('[data-act="play"]').disabled = !entries.length && !legacySteps(slide)
    let click = 0
    list.innerHTML = entries.map((e, i) => {
      const withPrevious = i > 0 && e.k === entries[i - 1].k
      if (!withPrevious) click++
      const label = EFFECTS.find((x) => x.key === e.key).label
      return `<li class="se-anim-row${selected().includes(e.el) ? ' se-on' : ''}" data-i="${i}">
        <span class="se-anim-n">${withPrevious ? '' : click}</span>
        <span class="se-anim-body">
          <button type="button" class="se-anim-name" data-act="select" title="Select the block">${esc(label)}: ${esc(name(e.el))}</button>
          <span class="se-anim-tools">
            <select data-act="when" aria-label="When it plays" ${i === 0 ? 'disabled' : ''}><option value="click">On click</option><option value="with"${withPrevious ? ' selected' : ''}>With previous</option></select>
            <button type="button" data-act="up" title="Earlier" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" data-act="down" title="Later" ${i === entries.length - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" data-act="remove" title="Remove this animation">✕</button>
          </span>
        </span>
      </li>`
    }).join('')
    const legacy = legacySteps(slide)
    note.textContent = !entries.length && !legacy
      ? 'No animations. Select a block, then add one.'
      : legacy ? `The slide also has ${legacy} older step${legacy > 1 ? 's' : ''} (class="step", build) at clicks 1–${legacy}, which this list does not change.` : ''
  }

  // Draw the list again when the slide, its animations or the selection change.
  function update() {
    if (playing) return
    const slide = activeSlide()
    const next = read()
    const sig = [activeIndex(), legacySteps(slide), selected().map((el) => el.dataset.edit).join(','), next.map((e) => `${e.id}:${e.key}:${e.k}`).join(',')].join('|')
    entries = next
    if (sig === signature) return
    signature = sig
    render()
  }

  function setHover(el) {
    hovered?.classList.remove('se-anim-hover')
    hovered = el
    hovered?.classList.add('se-anim-hover')
  }

  async function play() {
    const slide = activeSlide()
    const i = activeIndex()
    if (!slide || playing) return
    const clicks = new Set([...entries.map((e) => e.k), ...Array.from({ length: legacySteps(slide) }, (_, n) => n + 1)]).size
    playing = true
    setHover(null)
    document.body.classList.add('se-preview')
    try {
      for (let s = 0; s <= clicks; s++) {
        location.hash = `#${i + 1}${s ? `.${s}` : ''}`
        await sleep(s === 0 ? 500 : PLAY_STEP)
      }
      await sleep(400)
    } finally {
      document.body.classList.remove('se-preview')
      location.hash = `#${i + 1}`
      playing = false
      signature = ''
      update()
    }
  }

  panel.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault() })
  panel.addEventListener('click', (event) => {
    const b = event.target.closest('button')
    if (!b || b.disabled) return
    if (b.dataset.act === 'play') return play()
    if (b.dataset.add) {
      const el = selected()[0]
      const order = current().filter((a) => !(a.id === el.dataset.edit && a.key === b.dataset.add))
      order.push({ id: el.dataset.edit, key: b.dataset.add, withPrevious: false })
      return commit(order)
    }
    const i = Number(b.closest('.se-anim-row')?.dataset.i)
    if (!Number.isInteger(i)) return
    const order = current()
    if (b.dataset.act === 'select') return onSelect(entries[i].el)
    if (b.dataset.act === 'remove') order.splice(i, 1)
    if (b.dataset.act === 'up' || b.dataset.act === 'down') {
      const j = b.dataset.act === 'up' ? i - 1 : i + 1
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    if (order[0]) order[0].withPrevious = false
    commit(order)
  })
  panel.addEventListener('change', (event) => {
    const menu = event.target.closest('select[data-act="when"]')
    if (!menu) return
    const i = Number(menu.closest('.se-anim-row').dataset.i)
    const order = current()
    order[i].withPrevious = menu.value === 'with'
    menu.blur()
    commit(order)
  })
  panel.addEventListener('pointerover', (event) => setHover(entries[Number(event.target.closest('.se-anim-row')?.dataset.i)]?.el ?? null))
  panel.addEventListener('pointerleave', () => setHover(null))

  return {
    element: panel,
    show() { document.body.append(panel); signature = ''; update() },
    hide() { setHover(null); panel.remove() },
    update,
  }
}
