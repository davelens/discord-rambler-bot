// The /steam-free-weekends command: turns Steam free weekend announcements on
// in a channel, or off. All the logic is in feed-command.js, and the texts are
// in feeds.js under 'steam-free-weekends'.
import { feedCommand } from '../feed-command.js'

export default feedCommand('steam-free-weekends')
