// The /steam-calendar command: shows the upcoming Steam sales, Fests and Next
// Fests to everyone.
//
// Its responsibility:
// - Get the calendar text from steam/calendar.js, and reply with it in an
//   embed.
// - Reply with an error message when the calendar cannot be read.
import { EmbedBuilder, SlashCommandBuilder } from 'discord.js'
import { CALENDAR_URL, fetchCalendarText } from '../steam/calendar.js'

export default {
  data: new SlashCommandBuilder()
    .setName('steam-calendar')
    .setDescription('Show the upcoming Steam sales, Fests and Next Fests'),

  execute: async (interaction) => {
    // Fetching can take longer than the 3 seconds Discord waits for a reply.
    await interaction.deferReply()

    let description

    try {
      description = await fetchCalendarText()
    } catch (err) {
      console.error('Steam calendar fetch failed:', err)
      return interaction.editReply('Could not read the Steam calendar. Try again later.')
    }

    const embed = new EmbedBuilder()
      .setColor(0x1b2838)
      .setTitle('Steam event calendar')
      .setURL(CALENDAR_URL)
      .setDescription(description.slice(0, 4096))
      .setFooter({ text: 'Events usually start and end at 10AM Pacific.' })
    await interaction.editReply({ embeds: [embed] })
  },
}
