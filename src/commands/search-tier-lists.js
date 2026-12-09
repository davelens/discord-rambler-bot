// The !search-tier-lists command: lists the tier lists and the games on them
// that match a text, also with typos, to everyone. It has no slash form.
//
// - Find them with fuzzySearchTierLists() of reviews.js; games without lists
//   do not count.
// - Reply with at most 10 titles, best match first, each game with the names
//   of its lists, and tell to use !tier-list for the links.
import { escapeMarkdown } from 'discord.js'

const MAX_ITEMS = 10

export default {
  name: 'search-tier-lists',

  message: async (message, text, { reviews }) => {
    const query = text.trim()
    const found = reviews.fuzzySearchTierLists(query)
    const names = new Map(reviews.lists.map((l) => [l.url, l.title]))
    // A list link of a game that is not on the tier lists page has no name.
    const line = ({ title, lists }) => {
      const on = lists?.map((url) => names.get(url)).filter(Boolean) ?? []
      return `* ${escapeMarkdown(title)}${on.length ? ` (${escapeMarkdown(on.join(', '))})` : ''}\n`
    }
    const more = found.length > MAX_ITEMS ? `…and ${found.length - MAX_ITEMS} more. ` : ''
    let content = `Tier lists and games on tier lists that match "${query}":\n`
      + found.slice(0, MAX_ITEMS).map(line).join('')
      + `${more}Use \`!tier-list <list or game>\` for the links.`

    if (!query) content = 'Use: `!search-tier-lists <text>`'
    else if (!found.length) content = `No tier list or game on a tier list matches "${query}".`

    await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } })
  },
}
