// The blog's own top bar, if it has one: src/Header.astro. Post.astro and the home page show it at the top of the page,
// full width, in place of the line of links back to the site (`site.home`). Decks do not show it.
const found = Object.values(import.meta.glob('/src/Header.astro', { eager: true }))
export const Header = found[0]?.default ?? null
