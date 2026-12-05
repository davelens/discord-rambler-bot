// The /review command, and !review: links a review of a game to everyone.
//
// - Find the game in the review index; games that are only in lists do not
//   count.
// - Reply with the title and the link to the latest review, or to review
//   `number:` (1 is the oldest). A game with one review ignores `number:`.
// - `!review <game> [number]` does the same in a normal message, so that the
//   trigger is visible. A number at the end is the review number, unless the
//   full text matches a title (such as "PowerWash Simulator 2").
import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from 'discord.js'
import { autocompleteGames, findGame, gameOption } from '../game-option.js'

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
    let query = text.trim()
    let number = null
    const split = query.match(/^(.*\S)\s+([1-9]\d*)$/)

    if (split && !reviews.search(query, 'reviews').length) [query, number] = [split[1], Number(split[2])]

    const { content, error } = query ? reviewReply(reviews, query, number) : { error: 'Use: `!review <game> [number]`' }
    await message.reply({ content: content ?? error, allowedMentions: { parse: [], repliedUser: false } })
  },
}
