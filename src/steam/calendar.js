// The Steam calendar: the text of /steam-calendar.
//
// - Read Valve's Upcoming Steam Events page, and get the name and dates of
//   each announced event from its HTML (fetchCalendar(), also used by
//   feeds.js to tell official Steam events from third-party sales events).
// - Return one line per event that has not ended, by start date. Running
//   events get "(now)".
// - Log a warning for each event with dates that it cannot read.
//
// The page has no API, and each event format has its own parse rule. The
// command itself is in commands/steam-calendar.js.
import { get } from './feeds.js'

// Valve's list of upcoming sales, Fests and Next Fests. It is meant for
// developers, but public.
export const CALENDAR_URL = 'https://partner.steamgames.com/doc/marketing/upcoming_events'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const ENTITIES = { amp: '&', quot: '"', '#39': "'", nbsp: ' ', lt: '<', gt: '>' }
export const decodeEntities = (html) => html.replace(/&(\w+|#\d+);/g, (m, e) => ENTITIES[e] ?? m)
const stripTags = (html) =>
  decodeEntities(html.replace(/<[^>]+>/g, ' '))
  .replace(/\s+/g, ' ')
  .trim()

// "17 December, 2026", "November 26th 10AM PT" or "21, 2027" to its parts;
// missing parts are undefined.
const parseDay = (text) => {
  const month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, 'i').test(text))

  return {
    month: month < 0 ? undefined : month,
    day: Number(text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/)?.[1]) || undefined,
    year: Number(text.match(/\b(\d{4})\b/)?.[1]) || undefined,
  }
}

// "February 22 - March 1, 2027", "June 14 - 21, 2027" or "Dec 28 - Jan 4" (in
// `defaultYear`) to UTC dates.
const parseRange = (text, defaultYear) => {
  const [a, b = a] = text.split(/\s+(?:-|–|through)\s+/i)
  const start = parseDay(a)
  const end = parseDay(b)
  end.month ??= start.month
  start.year ??= end.year ?? defaultYear

  if (start.month === undefined || !start.day || !end.day || !start.year) return null

  const date = ({ year, month, day }) => new Date(Date.UTC(year, month, day))
  const range = { start: date(start), end: date({ ...end, year: end.year ?? start.year }) }

  if (range.end >= range.start) return range

  // A range over New Year where only one side has a year.
  if (!end.year) range.end.setUTCFullYear(start.year + 1)
  else if (!a.match(/\d{4}/)) range.start.setUTCFullYear(end.year - 1)
  else return null
  return range
}

const day = (date) => date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

// Returns the announced Steam events as { name, start, end }; start and end
// are null when the dates are TBD.
// Throws when the page doesn't look like we expect.
export const fetchCalendar = async (fetchFn = fetch) => {
  const html = await (await get(fetchFn, CALENDAR_URL)).text()
  const events = []
  const add = (name, dates, year) => {
    if (/^TBD$/i.test(dates)) return events.push({ name, start: null, end: null })
    const range = parseRange(dates, year)

    if (range) events.push({ name, ...range })
    else console.warn(`Skipping Steam event with unrecognized dates: ${name} | ${dates}`)
  }

  // Each <h2> starts a section: "Winter Sale 2026 | <dates>",
  // "Black Friday 2026" or "2027 Fests" (a table).
  for (const section of html.split(/(?=<h2[\s>])/).slice(1)) {
    const heading = stripTags(section.match(/<h2[^>]*>(.*?)<\/h2>/s)?.[1] ?? '')
    const body = section.replace(/<h2[^>]*>.*?<\/h2>/s, '')
    const year = Number(heading.match(/\b(\d{4})\b/)?.[1]) || undefined
    const [name, dates] = heading.split(/\s*\|\s*/)

    if (dates) add(name, dates, year)

    for (const [, days, fest] of body.matchAll(/<tr>\s*<td>(.*?)<\/td>\s*<td>(.*?)<\/td>/gs)) {
      add(stripTags(fest), stripTags(days.replace(/<br\s*\/?>/g, ' - ')), year)
    }

    const period = stripTags(body).match(/\bfrom (.+?) through (.+?)[,.]/i)

    if (!dates && period) add(heading, `${period[1]} - ${period[2]}`, year)
  }

  if (!events.length) throw new Error('Steam events page has no events')
  return events
}

// Returns one line per announced Steam event that has not ended, by start date;
// events without dates (TBD) come last.
// Throws when the page doesn't look like we expect.
export const fetchCalendarText = async (fetchFn = fetch, now = new Date()) => {
  const events = await fetchCalendar(fetchFn)
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const lines = events
    .filter((e) => !e.end || e.end >= today)
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))
    .map(({ name, start, end }) => {
      if (!start) return `**${name}**: TBD`
      const dates = end > start ? `${day(start)} – ${day(end)}` : day(start)

      return `**${name}**: ${dates}${start <= now ? ' (now)' : ''}`
    })
  return lines.join('\n') || 'Nothing announced.'
}
