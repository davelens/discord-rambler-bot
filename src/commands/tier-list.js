// The /tier-list command: links the lists that mention a game to everyone.
//
// - Find the game in the review index; games without lists do not count.
// - Reply with the title and one "* " line per list.
import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from 'discord.js'
import { autocompleteGames, findGame, gameOption } from '../game-option.js'

export default {
  data: new SlashCommandBuilder()
    .setName('tier-list')
    .setDescription('Link to the Rambling Reviews lists that mention a game')
    .addStringOption(gameOption),

  autocomplete: autocompleteGames('lists'),

  execute: async (interaction, { reviews }) => {
    const { game, error } = findGame(reviews, interaction.options.getString('game', true), 'lists', 'tier list')

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral })

    await interaction.reply({
      content: `**${escapeMarkdown(game.title)}**\n${game.lists.map((url) => `* ${url}`).join('\n')}`,
      allowedMentions: { parse: [] },
    })
  },
}
