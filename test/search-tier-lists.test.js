import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import searchTierLists from '../src/commands/search-tier-lists.js'
import { openReviews } from '../src/reviews.js'
import { fakeFetch, listsPage } from './fake-substack.js'

const P = 'https://ramblingreviews.substack.com/p/'
const HTML = `<div class="available-content">
<p><span>Potion Permit: </span><a href="${P}a">W1</a><span>, </span><a href="${P}tidying-games">L1</a></p>
<p><span>Potions Galore: </span><a href="${P}b">W1</a></p>
<p><span>Potion Pantry: </span><a href="${P}witchy-games">L1</a></p>
<p><span>Unpacking: </span><a href="${P}tidying-games">L1</a><span>, </span><a href="${P}potions">L2</a></p>`
const LISTS = listsPage([
  { title: 'Potion games tier list.', subtitle: 'Games where bottles and recipes get mixed.', canonical_url: `${P}potions` },
  { title: 'Tidy up / sorting / shelving games tier list. ', subtitle: 'Games where you put items on shelves.', canonical_url: `${P}tidying-games` },
])

const say = async (text) => {
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(HTML, LISTS))
  await reviews.refresh()
  const replies = []
  await searchTierLists.message({ reply: async (r) => { replies.push(r) } }, text, { reviews })
  return replies[0]
}

test('!search-tier-lists lists the matching lists and games in one list, with the lists of each game, without pings', async () => {
  const r = await say('potoin')
  assert.equal(r.content, 'Tier lists and games on tier lists that match "potoin":\n'
    + '* Potion games tier list\n* Potion Pantry\n* Potion Permit (Tidy up / sorting / shelving games tier list)\n'
    + 'Use `!tier-list <list or game>` for the links.')
  assert.deepEqual(r.allowedMentions, { parse: [], repliedUser: false })
})

test('!search-tier-lists finds lists by keyword, with typos', async () => {
  assert.equal((await say('shelvs')).content, 'Tier lists and games on tier lists that match "shelvs":\n'
    + '* Tidy up / sorting / shelving games tier list\nUse `!tier-list <list or game>` for the links.')
  assert.match((await say('unpackng')).content, /\* Unpacking \(Tidy up \/ sorting \/ shelving games tier list, Potion games tier list\)\n/)
})

test('!search-tier-lists shows at most 10 matches', async () => {
  const html = `<div class="available-content">${Array.from({ length: 12 }, (_, i) => `<p><span>Game ${String(i + 1).padStart(2, '0')}: </span><a href="${P}potions">L1</a></p>`).join('')}`
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(html, LISTS))
  await reviews.refresh()
  const replies = []
  await searchTierLists.message({ reply: async (r) => { replies.push(r) } }, 'game', { reviews })
  assert.match(replies[0].content, /\* Game 10 \(Potion games tier list\)\n…and 4 more\. Use/)
})

test('!search-tier-lists tells when nothing matches, or how to use it', async () => {
  assert.equal((await say('zzz')).content, 'No tier list or game on a tier list matches "zzz".')
  assert.equal((await say('')).content, 'Use: `!search-tier-lists <text>`')
})
