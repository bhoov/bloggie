// Bold and italic for words selected on a slide (formatWords in source.js): the mark goes on, and comes off again,
// for the whole of a bold phrase, for part of it, and for the <strong> the editor writes where ** does not work.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEdit, copyBlocks } from './source.js'

const deck = (body) => `---\nlayout: x\n---\n\n# Title\n\n## The **Bold** Title\n\n${body}\n`
const bodyOf = (source) => source.split('## The **Bold** Title\n\n')[1].trim()
// The words `selected` of a paragraph that reads `plain` on the page, given `mark`.
const style = (body, plain, selected, mark = 'strong', id = '1/0') => {
  const start = plain.indexOf(selected)
  return applyEdit(deck(body), { type: 'words', id, plain, start, end: start + selected.length, mark }).source
}

test('bold goes on words, and comes off the same words', () => {
  const plain = 'Train for hours then stop.'
  const on = bodyOf(style('Train for hours then stop.', plain, 'hours'))
  assert.equal(on, 'Train for **hours** then stop.')
  assert.equal(bodyOf(style(on, plain, 'hours')), 'Train for hours then stop.')
})

test('bold comes off part of a bold phrase, and the rest stays bold', () => {
  const plain = 'Hours of training on a GPU'
  assert.equal(bodyOf(style('**Hours of training** on a GPU', plain, 'of training')), '**Hours** of training on a GPU')
  assert.equal(bodyOf(style('**Hours of training** on a GPU', plain, 'of')), '**Hours** of **training** on a GPU')
  assert.equal(bodyOf(style('**Hours of training** on a GPU', plain, 'ours')), '**H**ours **of training** on a GPU')
})

test('bold comes off a phrase with italic inside it, and the italic stays', () => {
  const plain = 'Some bold nested words here.'
  const body = 'Some **bold *nested* words** here.'
  assert.equal(bodyOf(style(body, plain, 'bold nested words')), 'Some bold *nested* words here.')
  assert.equal(bodyOf(style(body, plain, 'nested')), 'Some **bold** *nested* **words** here.')
  assert.equal(bodyOf(style(body, plain, 'ested')), 'Some **bold** *nested* **words** here.')
})

test('bold comes off the <strong> that the editor writes where ** does not work', () => {
  const plain = 'Train for hours; then stop now, and rest.'
  const body = 'Train for **hours**<strong>;</strong> then <strong>stop now</strong>, and rest.'
  assert.equal(bodyOf(style(body, plain, 'hours;')), 'Train for hours; then <strong>stop now</strong>, and rest.')
  assert.equal(bodyOf(style(body, plain, 'stop')), 'Train for **hours**<strong>;</strong> then stop **now**, and rest.')
})

test('italic comes off part of an italic phrase', () => {
  const plain = 'and rest a while please.'
  assert.equal(bodyOf(style('and *rest a while* please.', plain, 'a while', 'emphasis')), 'and *rest* a while please.')
})

test('bold comes off words of a slide title', () => {
  const source = style('Body.', 'The Bold Title', 'Bold', 'strong', '1/t')
  assert.match(source, /^## The Bold Title$/m)
})

test('bold on words joins the bold they touch, or that only white space parts from them, into one', () => {
  const plain = 'Train for hours then stop.'
  assert.equal(bodyOf(style('Train for **hours** then stop.', plain, 'hours then')), 'Train for **hours then** stop.')
  assert.equal(bodyOf(style('Train for **hours** then stop.', plain, 'for hours')), 'Train **for hours** then stop.')
  assert.equal(bodyOf(style('Train for **hours** then stop.', plain, 'then')), 'Train for **hours then** stop.')
  assert.equal(bodyOf(style('Train for **hours** then **stop**.', plain, 'then')), 'Train for **hours then stop**.')
  assert.equal(bodyOf(style('Train for hou**rs** then stop.', plain, 'hou')), 'Train for **hours** then stop.')
  assert.equal(bodyOf(style('Train **for** hours **then** stop.', plain, 'for hours then')), 'Train **for hours then** stop.')
})

test('bold taken off and put back gives the source it started from', () => {
  const plain = 'Hours of training on a GPU'
  const off = style('**Hours of training** on a GPU', plain, 'of')
  assert.equal(bodyOf(style(bodyOf(off), plain, 'of')), '**Hours of training** on a GPU')
})

test('bold joins across a link or a colored span that it covers, and keeps italic inside', () => {
  const plain = 'See the paper now and rest a while.'
  assert.equal(bodyOf(style('See [the paper](https://x.org) now and *rest* a while.', plain, 'the paper now')), 'See **[the paper](https://x.org) now** and *rest* a while.')
  assert.equal(bodyOf(style('See the paper now and *rest* a while.', plain, 'and rest a')), 'See the paper now **and *rest* a** while.')
  assert.equal(bodyOf(style('See <span style="color: red">the paper</span> **now** and rest.', 'See the paper now and rest.', 'the paper')), 'See **<span style="color: red">the paper</span> now** and rest.')
})

test('bold on a colored word goes around its span, and comes off again', () => {
  const plain = 'See the paper now.'
  const on = bodyOf(style('See <span style="color: red">the paper</span> now.', plain, 'the paper'))
  assert.equal(on, 'See **<span style="color: red">the paper</span>** now.')
  assert.equal(bodyOf(style(on, plain, 'the paper')), 'See <span style="color: red">the paper</span> now.')
})

test('bold on part of a link marks only the selected words', () => {
  const plain = 'See the paper now.'
  assert.equal(bodyOf(style('See [the paper](https://x.org) now.', plain, 'paper now')), 'See [the **paper**](https://x.org) **now**.')
})

test('bold across two list items marks each item on its own', () => {
  const plain = 'Millions of parameters Hours of training'
  assert.equal(bodyOf(style('- **Millions** of parameters\n- Hours of training', plain, 'parameters Hours')), '- **Millions** of **parameters**\n- **Hours** of training')
})

const twoSlides = `---
layout: x
---

# Title

## One

First paragraph.

<Box style="translate: 10px 20px">
- a list
- of two
</Box>

## Two

- another list

# Divider
`

test('copied blocks keep their Box, and paste after the selected block of another slide', () => {
  const texts = copyBlocks(twoSlides, ['1/1', '1/0'])
  assert.deepEqual(texts, ['First paragraph.', '<Box style="translate: 10px 20px">\n- a list\n- of two\n</Box>'])
  const { source, pasted } = applyEdit(twoSlides, { type: 'paste', after: '2/0', texts })
  assert.deepEqual(pasted, ['2/1', '2/2'])
  assert.match(source, /## Two\n\n- another list\n\nFirst paragraph\.\n\n<Box style="translate: 10px 20px">\n- a list\n- of two\n<\/Box>\n\n# Divider/)
})

test('a pasted list next to a list takes the other bullet, so it stays a block of its own', () => {
  const { source, pasted } = applyEdit(twoSlides, { type: 'paste', after: '2/0', texts: ['- pasted item'] })
  assert.deepEqual(pasted, ['2/1'])
  assert.match(source, /- another list\n\n\* pasted item\n/)
})

test('a paste on a slide with only a title goes first', () => {
  const divider = applyEdit(twoSlides, { type: 'paste', after: '3/t', texts: ['Pasted.'] })
  assert.deepEqual(divider.pasted, ['3/0'])
  assert.match(divider.source, /# Divider\n\nPasted\.\n$/)
})

test('a title cannot be copied', () => {
  assert.throws(() => copyBlocks(twoSlides, ['1/t']), /title cannot be copied/)
})

test('a deleted title is emptied, keeping its heading and kind; typing fills it again', () => {
  const deck = `---\nlayout: x\n---\n\n# Talk\n\n## [demo zoom=1] An Energy **Model** Descends\n\n<Figure />\n\n## Plain Title\n\nText.\n\n# Divider\n\n<Slide kind="text" title="Hand made">\n\nBody.\n\n</Slide>\n`
  const demo = applyEdit(deck, { type: 'delete', id: '1/t' }).source
  assert.match(demo, /^## \[demo zoom=1\]\n\n<Figure \/>/m)
  assert.match(applyEdit(demo, { type: 'text', id: '1/t', text: 'New Title' }).source, /^## \[demo zoom=1\] New Title$/m)
  assert.match(applyEdit(deck, { type: 'delete', id: '2/t' }).source, /^## \[text\]$/m)
  assert.match(applyEdit(deck, { type: 'delete', id: '3/t' }).source, /^# \[divider\]$/m)
  assert.match(applyEdit(deck, { type: 'delete', id: '0/t' }).source, /^# \[title\]$/m)
  assert.match(applyEdit(deck, { type: 'delete', id: '4/t' }).source, /<Slide kind="text" title="">/)
  assert.equal(applyEdit(deck, { type: 'text', id: '2/t', text: '  ' }).source, applyEdit(deck, { type: 'delete', id: '2/t' }).source)
})

test('transitions: the deck\'s in the front matter, a slide\'s in its tag, and none removes them', () => {
  const source = `---\nlayout: x\ntitle: T\n---\n\n# Title\n\n## Second\n\nText\n\n<Slide kind="text" title="Three">\n\nHello\n\n</Slide>\n`
  const fade = applyEdit(source, { type: 'deck-transition', value: 'fade' }).source
  assert.match(fade, /^title: T\ntransition: fade\n---$/m)
  assert.match(applyEdit(fade, { type: 'deck-transition', value: 'push' }).source, /^transition: push$/m)
  assert.equal(applyEdit(fade, { type: 'deck-transition', value: 'none' }).source, source)
  const second = applyEdit(source, { type: 'slide-transition', slide: 1, value: 'fade' }).source
  assert.match(second, /^## \[text transition=fade\] Second$/m)
  assert.equal(applyEdit(second, { type: 'slide-transition', slide: 1, value: '' }).source, source)
  const third = applyEdit(source, { type: 'slide-transition', slide: 2, value: 'push' }).source
  assert.match(third, /<Slide kind="text" title="Three" transition="push">/)
  assert.equal(applyEdit(third, { type: 'slide-transition', slide: 2, value: '' }).source, source)
  assert.throws(() => applyEdit(source, { type: 'deck-transition', value: 'spin' }), /unknown transition/)
})


test('a pin is one step: pinned=true in the tag, and each block\'s place in its Box; unpinning takes them back out', () => {
  const source = `---\nlayout: x\n---\n\n# Title\n\n## Second\n\nFirst paragraph.\n\n- a list\n\n<Slide kind="text" title="Three">\n\nHello\n\n</Slide>\n`
  const pin = { type: 'batch', edits: [{ type: 'slide-pinned', slide: 1, value: true }, { type: 'style', id: '1/t', set: { translate: '88px 64px' } }, { type: 'style', id: '1/0', set: { translate: '88px 300px' } }, { type: 'style', id: '1/1', set: { translate: '88px 420px', width: '1424px' } }] }
  const pinned = applyEdit(source, pin)
  assert.equal(pinned.inverse, undefined) // the page draws the pinned slide again from the server's render
  assert.match(pinned.source, /^## \[text pinned=true titleStyle="translate: 88px 64px"\] Second\n\n<Box style="translate: 88px 300px">\nFirst paragraph\.\n<\/Box>\n\n<Box style="translate: 88px 420px; width: 1424px">\n- a list\n<\/Box>$/m)
  const unpin = { type: 'batch', edits: [{ type: 'slide-pinned', slide: 1, value: false }, ...['1/t', '1/0', '1/1'].map((id) => ({ type: 'style', id, set: { translate: null, width: null } }))] }
  assert.equal(applyEdit(pinned.source, unpin).source, source)
  assert.match(applyEdit(source, { type: 'slide-pinned', slide: 2, value: true }).source, /<Slide kind="text" title="Three" pinned="true">/)
})

test('a new block on a pinned slide is written with its place: a paste with sets, a new paragraph with set', () => {
  const { source, pasted } = applyEdit(twoSlides, { type: 'paste', after: '2/0', texts: ['Pasted.', '<Box style="translate: 1px 2px; color: red">\nKept.\n</Box>'], sets: [{ translate: '100px 200px', width: '600px' }, { translate: '300px 400px' }] })
  assert.deepEqual(pasted, ['2/1', '2/2'])
  assert.match(source, /<Box style="translate: 100px 200px; width: 600px">\nPasted\.\n<\/Box>\n\n<Box style="translate: 300px 400px; color: red">\nKept\.\n<\/Box>/)
  const added = applyEdit(twoSlides, { type: 'insert', after: '2/t', text: 'New text', set: { translate: '88px 450px', width: '1424px' } })
  assert.equal(added.id, '2/0')
  assert.match(added.source, /<Box style="translate: 88px 450px; width: 1424px">\nNew text\n<\/Box>/)
  assert.throws(() => applyEdit(twoSlides, { type: 'paste', after: '2/0', texts: ['A.'], sets: [] }), /places of the pasted blocks/)
})

test('a Box with a style around one element holds the block\'s style, since the page puts it after the element\'s', () => {
  const deck = `---\nlayout: x\n---\n\n# Title\n\n## Two\n\n<Box style="translate: 0px 113px">\n<p class="step">Words</p>\n</Box>\n`
  const { source } = applyEdit(deck, { type: 'style', id: '1/0', set: { translate: '88px 649px' } })
  assert.match(source, /<Box style="translate: 88px 649px">\n<p class="step">Words<\/p>\n<\/Box>/)
})
