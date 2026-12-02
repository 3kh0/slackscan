<div align="center">
  <img width="256" height="256" alt="logo" src="https://github.com/user-attachments/assets/ebeaebee-3406-487f-9f4f-1ad1b86a4b76" />
  <h1>SlackScan</h1>
</div>

![Queries answered in the past 7 days](https://img.shields.io/endpoint?url=https%3A%2F%2Fslackscan.3kh0.net%2Fqueries)

Inspired by the popular bot on Telegram, [TgScan](https://tgdev.io/tgscan/), SlackScan can index channels and their members to provide information about what channels a user is in.

As a Hack Club exclusive, you can also look up a user's status in [Hack Club Account](https://auth.hackclub.com/) if their Slack ID is linked to their HCA account.

Using SlackScan is easy as DMing the bot a user mention (if you are in the Hack Club Slack) or using the `/scan` command anywhere in your workspace.

![x](https://github.com/user-attachments/assets/196749d5-b4b2-4dc5-8ffa-edf1cb050927)

## Features

- Yoinks channels
- Yoinks members in said channels
- If people are schizo about privacy, you can opt out
- If you're in Hack Club, you can look up people's HCA status
- Shows [NDA signing status](https://nda.hackclub.com/) alongside user details
- Find people's username, which commonly includes part of their real email (not a bug, just a feature)
- Better than stalking people manually

## Setup

Want to stalk people on your own Slack workspace? Here's how to set it up:

1. Clone the code and install packages with `pnpm i`.
2. Get a Slack app with these scopes: `channels:read`, `chat:write`, `commands`, `users:read`, `groups:read`. Enable Event Subscriptions and set the Request URL to `https://your-domain.com/slack/events`. Subscribe to `message.im` and `message.channels` bot events. For the `/scan` slash command, set the Request URL to `https://your-domain.com/slack/events`.
3. Set up a Postgres database (see the init.sql file for schema)
4. Create a `.env` file by copying `.env.example` and filling it in
5. SlackScan also supports a slash command, which you can register `/scan` in your Slack settings. Make sure to tick the "Escape channels, users, and links sent to your app" option and set the usage hint as "[user mention|user id]".
6. Run the app with `pnpm start` and the channel indexing script with `pnpm run index`.
7. Profit???

## API

There's also a public API so other apps can dig out channel data. No auth, but it's rate limited per IP (defaults 60/min).

| Method & path | What you get |
| --- | --- |
| `GET /health` | liveness check |
| `GET /channels` | all indexed channels |
| `GET /users/:uid/channels` | channels a user is in (empty if they opted out) |
| `GET /stats` | counts: channels, private channels, users, opted-out, last scan time |
| `GET /queries` | answered queries in the rolling past 7 days |

## Legal mumbo jumbo

Don't use this to be weird, okay? Just don't be a dic,k and if you get in trouble, fuck around and find out. Don't sue me.
