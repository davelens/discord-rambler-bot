// The GOG feed: finds the game that GOG gives away now.
//
// - Read the sections of the GOG homepage, and find the giveaway section.
// - Return the game in it as an announcement { key, title, url, image,
//   endDate }, or null when there is no giveaway.
// - Return null too while the homepage does not show the giveaway yet: GOG
//   adds the section before the giveaway goes live.
// - Throw when the response of GOG has an unknown format, so that a change at
//   GOG shows in the logs.
//
// GOG has no API for this. See the README for how it works.

// Page paths are hex-encoded: "/" is "2f".
const BASE = 'https://sections.gog.com/v1/pages/2f'
const QUERY = '?countryCode=US&locale=en-US&currencyCode=USD'
const TIMEOUT_MS = 30_000

const HOMEPAGE = 'https://www.gog.com/en'

const get = async (fetchFn, url) => {
  // A hung request would stall every later poll, since polls are serialized.
  const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })

  if (!res.ok) throw new Error(`GOG request failed: ${res.status} ${url}`)

  return res
}

const getJson = async (fetchFn, url) => (await get(fetchFn, url)).json()

const isHttpUrl = (s) => /^https?:$/.test(URL.parse(s)?.protocol)

// Logged on change, so a renamed giveaway section shows up in the logs.
let lastSectionTypes

// Returns the active giveaway, or null when there is none.
// Throws when GOG's response doesn't look like we expect.
export const fetchGiveaway = async (fetchFn = fetch) => {
  const page = await getJson(fetchFn, BASE + QUERY)

  if (!Array.isArray(page?.sections)) throw new Error('GOG page has no sections list')

  const sectionTypes = page.sections.map((s) => s?.sectionType).join(', ')

  if (sectionTypes !== lastSectionTypes) {
    console.log(`GOG homepage sections: ${sectionTypes}`)
    lastSectionTypes = sectionTypes
  }

  const section = page.sections.find((s) => s?.sectionType === 'GIVEAWAY_SECTION')

  if (!section) return null

  const { properties } = await getJson(fetchFn, `${BASE}/sections/${section.sectionId}${QUERY}`)
  const product = properties?.product
  const endDate = properties?.endDate ? new Date(properties.endDate) : null

  if (
    product?.id == null ||
    typeof product.title !== 'string' || !product.title ||
    typeof product.slug !== 'string' || !product.slug ||
    (endDate && isNaN(endDate))
  ) {
    throw new Error(`Unrecognized GOG giveaway section: ${JSON.stringify(properties).slice(0, 1000)}`)
  }

  // Discord's embed validation rejects anything but absolute http(s) image
  // URLs.
  const homepage = await (await get(fetchFn, HOMEPAGE)).text()

  if (!homepage.includes('id="giveaway"')) {
    console.log(`GOG giveaway section for ${product.title} is not on the homepage yet`)
    return null
  }

  const image = typeof product.coverHorizontal === 'string' ? product.coverHorizontal.replace(/^\/\//, 'https://') : null

  return {
    key: `${product.id}:${properties.endDate}`,
    title: product.title,
    url: `https://www.gog.com/en/game/${encodeURIComponent(product.slug)}`,
    image: isHttpUrl(image) ? image : null,
    endDate,
  }
}
