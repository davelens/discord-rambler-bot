import { LISTS_URL } from '../src/reviews.js'

const P = 'https://ramblingreviews.substack.com/p/'

// The tier lists page, cut down to the JSON that it embeds.
export const listsPage = (posts) =>
  `<html><script type="application/json" id="preloads-json">${JSON.stringify({ tagPagePreloads: { posts } })}</script></html>`

export const LISTS_HTML = listsPage([
  { title: 'Survival games tier list.', subtitle: 'Games where you gather, build and fight.', canonical_url: `${P}survival` },
  { title: 'Terrarium games tier list.', subtitle: 'Idle games with critters in a terrarium or garden.', canonical_url: `${P}terrarium-games` },
  { title: 'Clearing games tier list.', subtitle: 'Games where you just empty out or destroy something.', canonical_url: `${P}clearing` },
])

// Answers the tier lists page with listsHtml, and other pages with indexHtml.
// A null page fails with 503.
export const fakeFetch = (indexHtml, listsHtml = LISTS_HTML) => async (url) => {
  const body = url === LISTS_URL ? listsHtml : indexHtml
  return { ok: !!body, status: body ? 200 : 503, text: async () => body }
}
