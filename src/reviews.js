// The review index: which games Rambling Reviews reviewed, and in which posts.
//
// - Read the index post on Substack, and get each game with the links to its
//   reviews (W1, W2, ...) and the lists that mention it (L1, L2, ...), oldest
//   first.
// - Read all posts from the archive API, and keep the title of each post
//   (for !review). Get each post with the "Tier lists" tag as a list, with
//   its link and keywords from its title and subtitle (so "clearing" finds
//   the clearing games list).
// - Remove the list links of the games that go to a page that is gone (404),
//   such as a list that was not published.
// - gameLink(): link to the heading of a game in a post, for !review.
// - Keep the games, lists and posts in a JSON file, so that a restart does
//   not need the pages. refresh() replaces the file; a failed refresh keeps
//   the old data.
// - search(): find games by part of their title, for /review and /tier-list.
// - searchLists(): find lists by part of their name or keywords, for the
//   autocomplete of /tier-list.
// - find(): find lists and games by exact title or keyword, else with typos,
//   for !review.
//
// index.js refreshes the file when it is older than 24 hours, and
// /refresh-review-cache refreshes it at once.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { decodeEntities } from './steam/calendar.js'

export const INDEX_URL = 'https://ramblingreviews.substack.com/p/index'
// The API gives at most 25 posts per request, and a cursor for the next ones.
export const ARCHIVE_URL = 'https://ramblingreviews.substack.com/api/v1/archive?sort=new&limit=25'
const TIMEOUT_MS = 30_000

// Returns [{ title, reviews: [url], lists: [url] }], with the links of a kind
// by number. Throws when the page has no games.
export const parseIndex = (html) => {
  const post = html.split('<div class="available-content">')[1] ?? ''
  const games = []

  // Each game is <p><span>Title: </span><a href="...">W1</a><span>, </span>...</p>
  for (const [, title, links] of post.matchAll(/<p><span>(.*?): <\/span>(.*?)<\/p>/gs)) {
    const found = [...links.matchAll(/<a href="([^"]+)">([WL])(\d+)<\/a>/g)]
      .sort((a, b) => a[3] - b[3])
    const urls = (kind) => found.filter((a) => a[2] === kind).map((a) => decodeEntities(a[1]))

    games.push({ title: decodeEntities(title), reviews: urls('W'), lists: urls('L') })
  }

  if (!games.length) throw new Error('Review index has no games')

  const total = Number(post.match(/index of all (\d+) games/)?.[1])

  if (total && total !== games.length) console.warn(`Review index says ${total} games, but ${games.length} were read`)
  return games
}

// Lowercase words without accents: "Café Owner" to ['cafe', 'owner'].
const words = (text) =>
  text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) ?? []

// Words that tell nothing about one list, because they are in all of them or
// are filler.
const NOT_KEYWORDS = new Set([
  'about', 'and', 'bunch', 'else', 'for', 'game', 'games', 'get', 'into', 'just', 'like', 'list', 'not', 'optional',
  'other', 'out', 'putting', 'something', 'somewhere', 'the', 'their', 'them', 'tier', 'together', 'where', 'with',
  'you', 'your',
])

// Returns [{ title, url, keywords: [word] }] for each archive post with the
// "Tier lists" tag. Throws when there are none.
export const parseLists = (posts) => {
  const lists = posts.filter((p) => p.postTags?.some((t) => t.slug === 'lists'))

  if (!lists.length) throw new Error('Archive has no tier lists')

  return lists.map(({ title, subtitle, canonical_url }) => ({
    title: title.trim().replace(/\.$/, ''),
    url: canonical_url,
    keywords: [...new Set(words(`${title} ${subtitle ?? ''}`))].filter((w) => w.length > 2 && !NOT_KEYWORDS.has(w)),
  }))
}

// The anchor that Substack gives a heading: "Bronzebeard’s Tavern & Co. 🍻"
// to "bronzebeards-tavern-and-co".
export const anchor = (title) => words(title.replace(/['’]/g, '').replace(/&/g, ' and ')).join('-')

// The number of letters to add, remove, change or swap with the next letter to
// turn a into b (optimal string alignment distance).
const distance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])

  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

// 1 when query word q is word w or the start of it, less for each typo.
const similarity = (q, w) =>
  Math.max(
    1 - distance(q, w) / Math.max(q.length, w.length),
    q.length < w.length ? 1 - distance(q, w.slice(0, q.length)) / q.length : 0,
  )

// About one typo in 4 to 5 letters; words of 3 letters or less must be right.
const MIN_SIMILARITY = 0.75

// Items whose title contains `query`, without case, or with a keyword that
// starts with each word of `query`. Only the exact title when there is one.
const contains = (items, query) => {
  const q = query.trim().toLowerCase()
  const qw = words(q)
  const found = items.filter((i) =>
    i.title.toLowerCase().includes(q) || (qw.length && qw.every((w) => i.keywords?.some((k) => k.startsWith(w)))))
  const exact = found.find((i) => i.title.toLowerCase() === q)

  return exact ? [exact] : found
}

// Items with a similar word in the title or keywords for each word of
// `query`, in any order. Best match first, then by title.
const fuzzy = (items, query) => {
  const q = words(query)

  if (!q.length) return []

  return items
    .map((item) => {
      const w = [...words(item.title), ...(item.keywords ?? [])]
      const score = Math.min(...q.map((qw) => Math.max(0, ...w.map((tw) => similarity(qw, tw)))))
      return { item, score }
    })
    .filter(({ score }) => score >= MIN_SIMILARITY)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
    .map(({ item }) => item)
}

const fetchPage = async (fetchFn, url) => {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })

  if (!res.ok) throw new Error(`Request for ${url} failed: ${res.status}`)
  return res.text()
}

// True when the page at `url` is gone. A failed request is not, so that a
// network problem does not remove good links.
const isGone = (fetchFn, url) =>
  fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then(({ status }) => status === 404 || status === 410, () => false)

// All archive posts, newest first.
const fetchArchive = async (fetchFn) => {
  const posts = []
  let cursor = null

  do {
    const page = JSON.parse(await fetchPage(fetchFn, cursor ? `${ARCHIVE_URL}&cursor=${encodeURIComponent(cursor)}` : ARCHIVE_URL))
    posts.push(...page.posts)
    cursor = page.posts.length ? page.nextCursor : null
  } while (cursor)

  return posts
}

// Removes the list links that are gone from `games`. Links to the posts in
// `posts` are good, so only the other links are fetched.
const dropGoneLists = async (fetchFn, games, posts) => {
  const known = new Set(Object.keys(posts))
  const other = [...new Set(games.flatMap((g) => g.lists))].filter((url) => !known.has(url))
  const flags = await Promise.all(other.map((url) => isGone(fetchFn, url)))
  const gone = new Set(other.filter((_, i) => flags[i]))

  for (const url of gone) console.warn(`Review index links to a list that is gone, so it was removed: ${url}`)
  for (const game of games) game.lists = game.lists.filter((url) => !gone.has(url))
}

// Stored as: { fetchedAt: ISO date, games: [{ title, reviews, lists }],
// lists: [{ title, url, keywords }], posts: { url: { id, title } } }
export const openReviews = (file, fetchFn = fetch) => {
  let data = { fetchedAt: null, games: [], lists: [] }

  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }

  return {
    // Milliseconds since the epoch, 0 when never fetched. Also 0 for a file
    // from before the posts were kept, so that it is refreshed at once.
    get fetchedAt() {
      return (data.posts && Date.parse(data.fetchedAt)) || 0
    },

    // Returns { games, lists } with the number of each.
    refresh: async (now = new Date()) => {
      const games = parseIndex(await fetchPage(fetchFn, INDEX_URL))
      const posts = await fetchArchive(fetchFn)
      const fresh = {
        fetchedAt: now.toISOString(),
        games,
        lists: parseLists(posts),
        posts: Object.fromEntries(posts.map((p) => [p.canonical_url, { id: p.id, title: p.title }])),
      }
      await dropGoneLists(fetchFn, fresh.games, fresh.posts)
      // Write-then-rename so a crash mid-write can't corrupt the file.
      writeFileSync(`${file}.tmp`, JSON.stringify(fresh, null, 2))
      renameSync(`${file}.tmp`, file)
      data = fresh
      return { games: data.games.length, lists: data.lists.length }
    },

    // Games with links of `kind` ('reviews' or 'lists') whose title contains
    // `query`, without case. Only the exact title when there is one.
    search: (query, kind) => contains(data.games.filter((g) => g[kind].length), query),

    // All lists: [{ title, url, keywords }].
    get lists() {
      return data.lists ?? []
    },

    // The title of each post: { url: title }.
    get titles() {
      return Object.fromEntries(Object.entries(data.posts ?? {}).map(([url, p]) => [url, p.title]))
    },

    // The link to the heading of game `title` in the post at `url`. Substack
    // opens the top of the post when it has no such heading, and the link is
    // `url` for a post that is not in the archive.
    gameLink: (title, url) => {
      const id = data.posts?.[url]?.id
      return id ? `${new URL(url).origin}/i/${id}/${anchor(title)}` : url
    },

    // Lists whose name contains `query`, or with keywords for each word of it,
    // like search().
    searchLists: (query) => contains(data.lists ?? [], query),

    // Lists and games with links: only the one with the exact title, or the
    // only list with `query` as keyword. Else the ones with a similar word for
    // each word of `query`, in any order; best match first, then by title.
    find: (query) => {
      const q = query.trim().toLowerCase()
      const items = [...(data.lists ?? []), ...data.games.filter((g) => g.reviews.length || g.lists.length)]
      const exact = items.find((i) => i.title.toLowerCase() === q)
      const tagged = items.filter((i) => i.keywords?.includes(q))

      return exact ? [exact] : tagged.length === 1 ? tagged : fuzzy(items, query)
    },
  }
}
