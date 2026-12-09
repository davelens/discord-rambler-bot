import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openReviews, parseIndex, parseLists } from '../src/reviews.js'
import { LISTS_HTML, fakeFetch, listsPage } from './fake-substack.js'

const P = 'https://ramblingreviews.substack.com/p/'

// The format of the Substack index page, cut down.
const HTML = `<html><p>Not in the post</p><div class="available-content"><div class="body markup" dir="auto">
<p>Alphabetical index of all 3 games we have reviewed.</p><h2 class="header-anchor-post">A</h2>
<p><span>A Place for Every Potion: </span><a href="${P}fivemore">W1</a><span>, </span><a href="${P}unexpectedly">W2</a><span>, </span><a href="${P}tidying-games">L1</a></p>
<p><span>ARCHIVIST: Tidy Up &amp; Sort: </span><a href="${P}enshroudednext">W1</a><span>, </span><a href="${P}tidying-games">L1</a><span>, </span><a href="${P}cozy">L2</a></p>
<p><span>Aviarium: </span><a href="${P}terrarium-games">L1</a></p>
</div></div></html>`

const GAMES = [
  { title: 'A Place for Every Potion', reviews: [`${P}fivemore`, `${P}unexpectedly`], lists: [`${P}tidying-games`] },
  { title: 'ARCHIVIST: Tidy Up & Sort', reviews: [`${P}enshroudednext`], lists: [`${P}tidying-games`, `${P}cozy`] },
  { title: 'Aviarium', reviews: [], lists: [`${P}terrarium-games`] },
]

const LISTS = [
  { title: 'Survival games tier list', url: `${P}survival`, keywords: ['survival', 'gather', 'build', 'fight'] },
  { title: 'Terrarium games tier list', url: `${P}terrarium-games`, keywords: ['terrarium', 'idle', 'critters', 'garden'] },
  { title: 'Clearing games tier list', url: `${P}clearing`, keywords: ['clearing', 'empty', 'destroy'] },
]
const tmpFile = () => join(mkdtempSync(join(tmpdir(), 'reviews-')), 'reviews.json')

test('parseIndex reads each game with its reviews and lists in order', () => {
  assert.deepEqual(parseIndex(HTML), GAMES)
})

test('parseIndex sorts links by their number', () => {
  const html = `<div class="available-content"><p><span>X: </span><a href="${P}b">W2</a><span>, </span><a href="${P}a">W1</a></p>`
  assert.deepEqual(parseIndex(html)[0].reviews, [`${P}a`, `${P}b`])
})

test('parseIndex throws when the page has no games', () => {
  assert.throws(() => parseIndex('<div class="available-content"><p>Hi</p></div>'), /no games/)
})

test('parseLists reads each list with its title, link and keywords', () => {
  assert.deepEqual(parseLists(LISTS_HTML), LISTS)
})

test('parseLists throws when the page has no lists', () => {
  assert.throws(() => parseLists(listsPage([])), /no lists/)
  assert.throws(() => parseLists('<html></html>'), /no lists/)
})

test('a file without lists is refreshed at once', async () => {
  const file = tmpFile()
  writeFileSync(file, JSON.stringify({ fetchedAt: new Date().toISOString(), games: GAMES }))
  assert.equal(openReviews(file).fetchedAt, 0)
  assert.deepEqual(openReviews(file).searchLists('x'), [])
})

test('refresh saves the games and lists to the file, and a new instance reads them', async () => {
  const file = tmpFile()
  const reviews = openReviews(file, fakeFetch(HTML))
  assert.equal(reviews.fetchedAt, 0)

  assert.deepEqual(await reviews.refresh(new Date('2026-12-05T10:00:00Z')), { games: 3, lists: 3 })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { fetchedAt: '2026-12-05T10:00:00.000Z', games: GAMES, lists: LISTS })

  const reopened = openReviews(file, fakeFetch(null))
  assert.equal(reopened.fetchedAt, Date.parse('2026-12-05T10:00:00Z'))
  assert.equal(reopened.search('aviarium', 'lists')[0].title, 'Aviarium')
  assert.equal(reopened.searchLists('clearing')[0].url, `${P}clearing`)
})

test('refresh removes list links that are gone, but keeps them when the request fails', async () => {
  const answer = (cozy) => async (url, opts) => {
    if (url === `${P}cozy`) return cozy()
    assert.notEqual(url, `${P}terrarium-games`, 'a list on the lists page is not fetched')
    return fakeFetch(HTML)(url, opts)
  }
  const lists = async (cozy) => {
    const reviews = openReviews(tmpFile(), answer(cozy))
    await reviews.refresh()
    return reviews.search('archivist', 'lists')[0].lists
  }

  assert.deepEqual(await lists(async () => ({ ok: false, status: 404 })), [`${P}tidying-games`])
  assert.deepEqual(await lists(async () => { throw new Error('timeout') }), [`${P}tidying-games`, `${P}cozy`])
  assert.deepEqual(await lists(async () => ({ ok: false, status: 503 })), [`${P}tidying-games`, `${P}cozy`])
})

test('a failed refresh keeps the old games and lists', async () => {
  const file = tmpFile()
  await openReviews(file, fakeFetch(HTML)).refresh()
  const reviews = openReviews(file, fakeFetch('<html>changed</html>'))

  await assert.rejects(reviews.refresh(), /no games/)
  assert.equal(reviews.search('potion', 'reviews').length, 1)
  await assert.rejects(openReviews(file, fakeFetch(null)).refresh(), /503/)
  await assert.rejects(openReviews(file, fakeFetch(HTML, listsPage([]))).refresh(), /no lists/)
  assert.equal(openReviews(file).searchLists('').length, 3)
})

test('searchLists matches part of the name, or a keyword start for each word', async () => {
  const reviews = openReviews(tmpFile(), fakeFetch(HTML))
  await reviews.refresh()
  const titles = (query) => reviews.searchLists(query).map((l) => l.title)

  assert.deepEqual(titles('TERRARIUM GAMES'), ['Terrarium games tier list'])
  assert.deepEqual(titles('destr'), ['Clearing games tier list'])
  assert.deepEqual(titles('gather fight'), ['Survival games tier list'])
  assert.deepEqual(titles('gather garden'), [])
  assert.deepEqual(reviews.fuzzySearchTierLists('critrs').map((l) => l.title), ['Terrarium games tier list'])
  assert.deepEqual(reviews.fuzzySearchTierLists('aviarim').map((l) => l.title), ['Aviarium'])
})

test('search matches part of the title, without case, and only games of that kind', async () => {
  const reviews = openReviews(tmpFile(), fakeFetch(HTML))
  await reviews.refresh()
  const titles = (query, kind) => reviews.search(query, kind).map((g) => g.title)

  assert.deepEqual(titles('', 'reviews'), ['A Place for Every Potion', 'ARCHIVIST: Tidy Up & Sort'])
  assert.deepEqual(titles('TIDY', 'reviews'), ['ARCHIVIST: Tidy Up & Sort'])
  assert.deepEqual(titles('aviarium', 'reviews'), [])
  assert.deepEqual(titles('a', 'lists'), GAMES.map((g) => g.title))
})

test('fuzzySearch finds titles with typos, parts of words and words in any order, best first', async () => {
  const titles = ['Enshrouded', 'A Place for Every Potion', 'Potion Permit', 'Potions Galore', 'PowerWash Simulator 2', 'Alchemist Simulator']
  const html = `<div class="available-content">${titles.map((t) => `<p><span>${t}: </span><a href="${P}x">W1</a></p>`).join('')}
<p><span>Aviarium: </span><a href="${P}terrarium-games">L1</a></p>`
  const reviews = openReviews(tmpFile(), fakeFetch(html))
  await reviews.refresh()
  const fuzzy = (query) => reviews.fuzzySearch(query, 'reviews').map((g) => g.title)

  assert.deepEqual(fuzzy('enshruded'), ['Enshrouded'])
  assert.deepEqual(fuzzy('potoin'), ['A Place for Every Potion', 'Potion Permit', 'Potions Galore'])
  assert.deepEqual(fuzzy('potions'), ['Potions Galore', 'A Place for Every Potion', 'Potion Permit'])
  assert.deepEqual(fuzzy('permit potion'), ['Potion Permit'])
  assert.deepEqual(fuzzy('simulator powrwash'), ['PowerWash Simulator 2'])
  assert.deepEqual(fuzzy('SIM'), ['Alchemist Simulator', 'PowerWash Simulator 2'])
  assert.deepEqual(fuzzy('aviarium'), [])
  assert.deepEqual(fuzzy('zzz'), [])
  assert.deepEqual(fuzzy('  '), [])
})

test('search gives only the exact title when there is one', () => {
  const html = `<div class="available-content"><p><span>Enshrouded: </span><a href="${P}a">W1</a></p><p><span>Enshrouded 2: </span><a href="${P}b">W1</a></p>`
  const reviews = openReviews(tmpFile(), fakeFetch(html))
  return reviews.refresh().then(() => {
    assert.deepEqual(reviews.search('enshrouded', 'reviews').map((g) => g.title), ['Enshrouded'])
    assert.equal(reviews.search('enshr', 'reviews').length, 2)
  })
})
