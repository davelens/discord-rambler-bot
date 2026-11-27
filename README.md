# discord-rambler-bot

Posts free-to-keep game giveaways from GOG and Steam to Discord channels picked by server admins.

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
