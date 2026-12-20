// The /review command, and !review: links a review of a game to everyone.
//
// - Find the game in the review index; games that are only in lists do not
//   count.
// - Reply with the title and the link to the latest review, or to review
//   `number:` (1 is the oldest). A game with one review ignores `number:`.
// - `!review <text>` is the only ! command. It finds tier lists, reviewed
//   games and games on lists with find() of reviews.js, also with typos.
//   For one result, reply with its links: a list, or the latest review and
//   the lists of a game. For more, reply with at most 10 titles, best match
//   first, each a link, with the title of the post that a game links to.
//   A link of a game goes to its heading in the post, when there is one.
//   Discord shows a preview only for a reply with one link.
import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from 'discord.js'
import { autocompleteGames, findGame, gameOption } from '../game-option.js'

const MAX_RESULTS = 10

// Returns { content, links }: the text of the reply to `!review`, and the
// number of links in it.
const findReply = (reviews, query) => {
  const found = reviews.find(query)
  const link = (title, url) => `[${escapeMarkdown(title)}](${url})`
  // A link to a post that is not in the archive (anymore) has no title.
  const { titles } = reviews

  if (!found.length) return { content: `Nothing matches "${query}".`, links: 0 }

  if (found.length > 1) {
    const more = found.length > MAX_RESULTS ? `\n…and ${found.length - MAX_RESULTS} more.` : ''
    const lists = new Set(reviews.lists.map((l) => l.url))
    const line = (i) => {
      if (i.url) return `* ${link(i.title, i.url)} (tier list)`

      const url = i.reviews.at(-1) ?? i.lists.at(-1)
      const post = titles[url] && ` (${lists.has(url) ? 'list' : 'post'}: ${escapeMarkdown(titles[url])})`
      return `* ${link(i.title, reviews.gameLink(i.title, url))}${post || ''}`
    }
    const shown = found.slice(0, MAX_RESULTS)

    return { content: `Results for "${query}":\n${shown.map(line).join('\n')}${more}`, links: shown.length }
  }

  const [item] = found

  if (item.url) return { content: `**${escapeMarkdown(item.title)}**\n${item.url}`, links: 1 }

  const lines = [
    ...item.reviews.slice(-1).map((url) => `Review: ${reviews.gameLink(item.title, url)}`),
    ...(item.lists.length ? ['Tier lists:'] : []),
    ...item.lists.map((url) => `* ${titles[url] ? link(titles[url], reviews.gameLink(item.title, url)) : url}`),
  ]

  return { content: `**${escapeMarkdown(item.title)}**\n${lines.join('\n')}`, links: Math.min(item.reviews.length, 1) + item.lists.length }
}

// Returns { content } or { error }.
const reviewReply = (reviews, query, number) => {
  const { game, error } = findGame(reviews, query, 'reviews', 'review')

  if (error) return { error }

  const count = game.reviews.length

  if (count === 1) number = 1
  number ??= count

  if (number > count) return { error: `${game.title} has ${count} reviews. Pick a number from 1 to ${count}.` }

  return { content: `**${escapeMarkdown(game.title)}**\nMentioned in the following post:\n${game.reviews[number - 1]}` }
}

export default {
  data: new SlashCommandBuilder()
    .setName('review')
    .setDescription('Link to the Rambling Reviews review of a game')
    .addStringOption(gameOption)
    .addIntegerOption((opt) =>
      opt
        .setName('number')
        .setDescription('Which review, when there is more than one (1 is the oldest; default: the latest)')
        .setMinValue(1),
    ),

  autocomplete: autocompleteGames('reviews'),

  execute: async (interaction, { reviews }) => {
    const { content, error } = reviewReply(
      reviews,
      interaction.options.getString('game', true),
      interaction.options.getInteger('number'),
    )

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral })
    await interaction.reply({ content, allowedMentions: { parse: [] } })
  },

  // `!review <text>`; text is everything after "!review".
  message: async (message, text, { reviews }) => {
    const query = text.trim()
    const { content, links } = query ? findReply(reviews, query) : { content: 'Use: `!review <game or tier list>`', links: 0 }

    await message.reply({
      content,
      flags: links > 1 ? MessageFlags.SuppressEmbeds : undefined,
      allowedMentions: { parse: [], repliedUser: false },
    })
  },
}
