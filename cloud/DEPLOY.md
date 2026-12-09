# Run WhatToEat on Cloudflare Free

The zip includes a ready-built menu snapshot. For the first deployment you need a Cloudflare account, a Telegram bot token from @BotFather, Python 3.10+ and Node.js 22.12+ with npm. Use Ubuntu and run commands in the extracted WhatToEat folder. Stop any running copy of run_bot.sh first so the same Telegram bot has one receiver.

## 1. Create the rotation database

```bash
cd cloud
npx wrangler@4 login
npx wrangler@4 d1 create whattoeat-state
```

Copy the database UUID from the output. If Wrangler offers to edit your configuration automatically, decline and use the supplied template below. If you already created this database, get its UUID with `npx wrangler@4 d1 list`.

```bash
cp wrangler.example.json wrangler.json
nano wrangler.json
```

Replace REPLACE_WITH_DATABASE_ID with your UUID. Keep the DB binding name. If you already use the Worker name whattoeat-bot for another project, change the name here before deploying.

## 2. Deploy the bot and connect Telegram

```bash
npx wrangler@4 d1 execute whattoeat-state --remote --file=schema.sql
npx wrangler@4 deploy
python3 connect.py
```

If Cloudflare asks you to register a workers.dev subdomain, choose one. Paste your deployed workers.dev URL when connect.py asks. Enter the token at the hidden prompt or provide BOT_TOKEN through your local environment. The script installs both Worker secrets, registers the webhook, then verifies the registered URL. Registering it switches this Telegram bot to the new endpoint.

In Telegram send /start, choose the household size, meals and budget, then tap 🔀 Այլ առաջարկներ twice. Open a recipe and a shopping list. Recipes show quantities for the selected household. The budget covers ingredients consumed, and checkout rounds purchases to the packs available. The bot assumes salt, pepper and sunflower oil are in the pantry.

## 3. Refresh prices when you want

From the extracted WhatToEat folder, use the same local SQLite database on subsequent refreshes so its price history survives. The published snapshot keeps working while your computer is off.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install httpx
bash update.sh && python build_cloud.py && (cd cloud && npx wrangler@4 deploy)
```

For a recipe-only update, run `python3 recipes.py && python3 build_cloud.py && (cd cloud && npx wrangler@4 deploy)` from the project root. You only need connect.py again when switching the webhook URL or replacing credentials. A new snapshot tells users to refresh any old recipe buttons. D1 keeps each user's position in the rotation across deployments.

## How menus rotate

Price matching, meal selection and whole-pack shopping estimates run locally when the snapshot is built. The Worker reads the published snapshot and D1 stores a counter per Telegram user, household size, meal preset and budget. Repeating the same request advances up to 32 pages of up to three menus before cycling. Each page prefers dishes offered least recently. With a very tight budget there may be fewer than three combinations, shared dishes, or no matches. Open an existing recipe or shopping list as often as you like without advancing the counter.

The original local polling bot and CLI are included. The polling bot also rotates suggestions, with history held in memory until restart. The CLI retains its original ranked search.

## Troubleshooting

- An HTTP 404 when opening the Worker URL in a browser is expected. The bot accepts Telegram POSTs at /telegram.
- If Telegram is silent, check `npx wrangler@4 tail` in the cloud directory, confirm the D1 schema command succeeded and rerun connect.py with the exact deployed URL.
- To return to local polling, remove the Telegram webhook using the Bot API deleteWebhook method before starting run_bot.sh.
