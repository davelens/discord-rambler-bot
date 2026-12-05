// The review index: which games Rambling Reviews reviewed, and in which posts.
//
// - Read the index post on Substack, and get each game with the links to its
//   reviews (W1, W2, ...) and the lists that mention it (L1, L2, ...), oldest
//   first.
// - Keep the games in a JSON file, so that a restart does not need the page.
//   refresh() replaces the file; a failed refresh keeps the old games.
// - search(): find games by part of their title, for /review and /tier-list.
// - fuzzySearch(): find games with typos in the text too, for
//   !search-reviews.
//
// index.js refreshes the file when it is older than 24 hours, and
// /refresh-review-cache refreshes it at once.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { decodeEntities } from './steam/calendar.js'

export const INDEX_URL = 'https://ramblingreviews.substack.com/p/index'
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

// Stored as: { fetchedAt: ISO date, games: [{ title, reviews, lists }] }
export const openReviews = (file, fetchFn = fetch) => {
  let data = { fetchedAt: null, games: [] }

  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }

  return {
    // Milliseconds since the epoch, 0 when never fetched.
    get fetchedAt() {
      return Date.parse(data.fetchedAt) || 0
    },

    // Returns the number of games.
    refresh: async (now = new Date()) => {
      const res = await fetchFn(INDEX_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })

      if (!res.ok) throw new Error(`Review index request failed: ${res.status}`)

      const fresh = { fetchedAt: now.toISOString(), games: parseIndex(await res.text()) }
      // Write-then-rename so a crash mid-write can't corrupt the file.
      writeFileSync(`${file}.tmp`, JSON.stringify(fresh, null, 2))
      renameSync(`${file}.tmp`, file)
      data = fresh
      return data.games.length
    },

    // Games with links of `kind` ('reviews' or 'lists') whose title contains
    // `query`, without case. Only the exact title when there is one.
    search: (query, kind) => {
      const q = query.trim().toLowerCase()
      const games = data.games.filter((g) => g[kind].length && g.title.toLowerCase().includes(q))
      const exact = games.find((g) => g.title.toLowerCase() === q)

      return exact ? [exact] : games
    },

    // Games with links of `kind` that have a similar word for each word of
    // `query`, in any order. Best match first, then by title.
    fuzzySearch: (query, kind) => {
      const q = words(query)

      if (!q.length) return []

      return data.games
        .filter((g) => g[kind].length)
        .map((game) => {
          const w = words(game.title)
          const score = Math.min(...q.map((qw) => Math.max(0, ...w.map((tw) => similarity(qw, tw)))))
          return { game, score }
        })
        .filter(({ score }) => score >= MIN_SIMILARITY)
        .sort((a, b) => b.score - a.score || a.game.title.localeCompare(b.game.title))
        .map(({ game }) => game)
    },
  }
}
