import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import searchReviews from '../src/commands/search-reviews.js'
import { openReviews } from '../src/reviews.js'
import { fakeFetch } from './fake-substack.js'

const P = 'https://ramblingreviews.substack.com/p/'

const openFake = async (titles) => {
  const html = `<div class="available-content">${titles.map((t) => `<p><span>${t}: </span><a href="${P}x">W1</a></p>`).join('')}`
  const reviews = openReviews(join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json'), fakeFetch(html))
  await reviews.refresh()
  return reviews
}

const say = async (text, titles = ['Potion Permit', 'Potions Galore', 'Enshrouded']) => {
  const replies = []
  await searchReviews.message({ reply: async (r) => { replies.push(r) } }, text, { reviews: await openFake(titles) })
  return replies[0]
}

test('!search-reviews lists the matches, without pings', async () => {
  const r = await say('potoin')
  assert.equal(r.content, 'Reviewed games that match "potoin":\n* Potion Permit\n* Potions Galore\nUse `!review <game>` for the link.')
  assert.deepEqual(r.allowedMentions, { parse: [], repliedUser: false })
})

test('!search-reviews shows at most 10 matches', async () => {
  const r = await say('game', Array.from({ length: 12 }, (_, i) => `Game ${String(i + 1).padStart(2, '0')}`))
  assert.match(r.content, /\* Game 10\n…and 2 more\. Use/)
  assert.doesNotMatch(r.content, /Game 11/)
})

test('!search-reviews tells when nothing matches, or how to use it', async () => {
  assert.equal((await say('zzz')).content, 'No reviewed game matches "zzz".')
  assert.equal((await say('')).content, 'Use: `!search-reviews <text>`')
})
