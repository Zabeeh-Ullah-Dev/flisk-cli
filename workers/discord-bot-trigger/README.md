# Discord bot trigger

A Cloudflare Worker (`flisk-discord-bot-trigger`, maintained by the repository maintainers) that dispatches the [Discord badge bot](../../.github/workflows/discord-founding-role.yml) every **3 minutes** (`crons = ["*/3 * * * *"]` in `wrangler.toml`).

**Active in production:** this Worker is the sole automated trigger for `discord-founding-role.yml` (20 `workflow_dispatch` runs/hour = 480 runs/day, ~112 GitHub Actions runner minutes/day at a ~14 s median run duration). The workflow's own GitHub `schedule` trigger was removed because GitHub's cron did not fire reliably and contributors expect badge replies within minutes.

Every run handles new claims (`claims_only=true` on 19 of 20 runs/hour). The first run from minute 17 of each hour (minute `:18` UTC) sends `claims_only=false` to also run the hourly tier/belt level sync, and starts the [Cilytics](https://cilytics.flisk.si/) collect in `flisk-sh/cilytics`, whose own hourly schedule did not fire either. The Worker only dispatches; the Discord work stays in GitHub Actions, so the Worker stays far from its daily limits.

> **Actions tab tip:** Because this Worker generates ~90% of recent workflow runs in `flisk-sh/flisk-cli`, filter the GitHub Actions tab by workflow (for example `PR | CI | Checks` or `GEL`) when inspecting CI runs. To pause or stop the 3-minute polling, remove the cron trigger in the Cloudflare dashboard or delete the Worker with `npx wrangler@4 delete`.

## Set up

Deploy from this folder:

```bash
npx wrangler@4 deploy
```

Then create a fine-grained GitHub token limited to `flisk-sh/flisk-cli` and `flisk-sh/cilytics` with **Actions: Read and write**, and store it:

```bash
npx wrangler@4 secret put GITHUB_DISPATCH_TOKEN
```

The token expires, and the bot stops being started when it does. Replace it the same way. Worker errors appear in the Cloudflare dashboard under this Worker's logs.

## Restore the seat list

The bot stops with an error when the registry issue is missing or incomplete, so it can never restart numbering at 1. To restore it, from the repository root:

```bash
DISCORD_BOT_TOKEN=... node scripts/restore-founding-registry.mjs > registry.md
```

It only reads Discord. It starts from `scripts/data/founding-seats.json` (the 30 seats on badges.flisk.si, built 2026-11-24), adds later claims and Discord ids from the bot's replies in `#start-here`, and keeps each holder's current tier and belt. It fails and names the seats if any cannot be matched; add their `"discord"` id to that file and run it again.

`registry.md` contains Discord ids. Create an issue titled "Founding Contributors: the first 100" with that file as its body and the `community` label, then delete the file. The hourly bot fails without posting until this issue exists.
