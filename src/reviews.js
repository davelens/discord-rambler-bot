// The review index: which games Rambling Reviews reviewed, and in which posts.
//
// - Read the index post on Substack, and get each game with the links to its
//   reviews (W1, W2, ...) and the lists that mention it (L1, L2, ...), oldest
//   first.
// - Keep the games in a JSON file, so that a restart does not need the page.
//   refresh() replaces the file; a failed refresh keeps the old games.
// - search(): find games by part of their title, for /review and /tier-list.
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
  }
}
