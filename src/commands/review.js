// The /review command: links a review of a game to everyone.
//
// - Find the game in the review index; games that are only in lists do not
//   count.
// - Reply with the title and the link to the latest review, or to review
//   `number:` (1 is the oldest). A game with one review ignores `number:`.
import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from 'discord.js'
import { autocompleteGames, findGame, gameOption } from '../game-option.js'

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
    const game = await findGame(interaction, reviews, 'reviews', 'review')

    if (!game) return

    const count = game.reviews.length
    const number = count === 1 ? 1 : interaction.options.getInteger('number') ?? count

    if (number > count) {
      return interaction.reply({
        content: `${game.title} has ${count} reviews. Pick a number from 1 to ${count}.`,
        flags: MessageFlags.Ephemeral,
      })
    }

    await interaction.reply({
      content: `**${escapeMarkdown(game.title)}**\nMentioned in the following post:\n${game.reviews[number - 1]}`,
      allowedMentions: { parse: [] },
    })
  },
}
