# discord-rambler-bot

Posts free-to-keep game giveaways from GOG and Steam, and Steam free weekends, to Discord channels picked by server admins.

## Setup

1. Create an application at https://discord.com/developers/applications, add a bot, copy its token.
2. Invite it with the `bot` and `applications.commands` scopes and these permissions:
    - `View Channel`
    - `Send Messages`
    - `Embed Links`
3. `npm install`, `cp .env.example .env`, fill in `DISCORD_TOKEN`.
4. `npm start`

## Usage

Members with `Manage Server`-permissions can run:

- `/gog-giveaways set channel:#free-games`: post GOG giveaways there
- `/gog-giveaways off`: stop posting GOG giveaways
- `/steam-giveaways set channel:#free-games`: post Steam giveaways there
- `/steam-giveaways off`: stop posting Steam giveaways
- `/steam-free-weekends set channel:#free-weekends`: post Steam free weekends there
- `/steam-free-weekends off`: stop posting Steam free weekends

Polling to GOG and Steam happens every 30 minutes.
Each giveaway is posted once per server.
Config lives in `data.json` (override with `DATA_FILE`).

### How does it work?

#### GOG

So GOG has little in terms of API, but there's a way to *hopefully* determine when a giveway shows up.
[This URL](https://sections.gog.com/v1/pages/2f?countryCode=US&locale=en-US&currencyCode=USD) gives us a JSON object with all active page sections listed.
There is *supposedly* a `sectionType` value of `GIVEAWAY_SECTION` when one is active, which the bot attempts to read out. This is as of yet untested.

#### Steam

Steam has no API for this either, but its store search can filter on games (`category1=998`) that are free (`maxprice=free`) because of a discount (`specials=1`).
[This URL](https://store.steampowered.com/search/results/?maxprice=free&specials=1&category1=998&json=1&cc=us&l=english) returns those as JSON with only a name and logo per game; the bot reads the app ID from the logo URL.

#### Steam free weekends

Steam has no search filter for free weekends either, and SteamDB does not allow scraping.
[This endpoint](https://api.steampowered.com/IMarketingMessagesService/GetActiveMarketingMessages/v1/?input_json=%7B%22country%22%3A%22US%22%2C%22anonymous_user%22%3Atrue%7D) returns the popups that the Steam client shows. Messages of type `14` (`k_EMarketingMessageFreeWeekend`) announce a free weekend for the app in `associated_id`.
This is as of yet untested: it is unknown if every free weekend gets such a message. The bot logs each free weekend message in full, so compare those logs with SteamDB's `#free-weekends` channel.
