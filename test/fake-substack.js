import { ARCHIVE_URL } from '../src/reviews.js'

const P = 'https://ramblingreviews.substack.com/p/'

// One page of the archive API: the `lists` posts with the "Tier lists" tag,
// then the other `posts`.
export const archive = (lists, posts = [], nextCursor = null) => JSON.stringify({
  posts: [...lists.map((l) => ({ ...l, postTags: [{ slug: 'lists' }] })), ...posts],
  nextCursor,
})

export const LIST_POSTS = [
  { title: 'Survival games tier list.', subtitle: 'Games where you gather, build and fight.', canonical_url: `${P}survival` },
  { title: 'Terrarium games tier list.', subtitle: 'Idle games with critters in a terrarium or garden.', canonical_url: `${P}terrarium-games` },
  { title: 'Clearing games tier list.', subtitle: 'Games where you just empty out or destroy something.', canonical_url: `${P}clearing` },
]

const ARCHIVE = archive(LIST_POSTS)

// Answers the archive API with archiveJson, and other pages with indexHtml.
// A null page fails with 503.
export const fakeFetch = (indexHtml, archiveJson = ARCHIVE) => async (url) => {
  const body = url.startsWith(ARCHIVE_URL) ? archiveJson : indexHtml
  return { ok: !!body, status: body ? 200 : 503, text: async () => body }
}
