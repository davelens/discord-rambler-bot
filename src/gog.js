// Page paths are hex-encoded: "/" is "2f".
const BASE = 'https://sections.gog.com/v1/pages/2f'
const QUERY = '?countryCode=US&locale=en-US&currencyCode=USD'

async function getJson(fetchFn, url) {
  const res = await fetchFn(url)
  if (!res.ok) throw new Error(`GOG request failed: ${res.status} ${url}`)
  return res.json()
}

// Returns the active giveaway, or null when there is none.
export async function fetchGiveaway(fetchFn = fetch) {
  const page = await getJson(fetchFn, BASE + QUERY)
  const section = page.sections?.find((s) => s.sectionType === 'GIVEAWAY_SECTION')
  if (!section) return null

  const { properties } = await getJson(fetchFn, `${BASE}/sections/${section.sectionId}${QUERY}`)
  const product = properties?.product
  if (!product) return null

  return {
    key: `${product.id}:${properties.endDate}`,
    title: product.title,
    url: `https://www.gog.com/en/game/${product.slug}`,
    image: product.coverHorizontal,
    endDate: properties.endDate ? new Date(properties.endDate) : null,
  }
}
