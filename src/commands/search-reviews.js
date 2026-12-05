// The !search-reviews command: lists the reviewed games that match a text, also
// with typos, to everyone. It has no slash form.
//
// - Find the games with fuzzySearch() of reviews.js; games that are only in
//   lists do not count.
// - Reply with at most 10 titles, best match first, and tell to use !review
//   for the link.
import { escapeMarkdown } from 'discord.js'

const MAX_GAMES = 10

export default {
  name: 'search-reviews',

  message: async (message, text, { reviews }) => {
    const query = text.trim()
    const games = reviews.fuzzySearch(query, 'reviews')
    const more = games.length > MAX_GAMES ? `…and ${games.length - MAX_GAMES} more. ` : ''
    let content = `Reviewed games that match "${query}":\n`
      + games.slice(0, MAX_GAMES).map((g) => `* ${escapeMarkdown(g.title)}\n`).join('')
      + `${more}Use \`!review <game>\` for the link.`

    if (!query) content = 'Use: `!search-reviews <text>`'
    else if (!games.length) content = `No reviewed game matches "${query}".`

    await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } })
  },
}
