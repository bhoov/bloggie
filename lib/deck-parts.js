// The deck modules the dev server compiles (deck-modules.js), by module path, for the deck's plugins
// (slide-headings.js, jump/annotate.js):
//   a deck's slides.mdx    { version }                 the deck compiled as an import of each slide's module;
//                                                      version: the hash of the text of the deck (editor/source.js
//                                                      renderVersion), which the page names for the slide editor
//   a slide's module       { deck, index, sawTitle,    one slide: its deck's path, its index in the deck,
//                            line, source }            whether a title slide came before it, how many lines
//                                                      its slide starts below its line in the module, and the
//                                                      deck's text it was cut from
export const deckParts = new Map()
