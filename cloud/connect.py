"""Install Telegram secrets and register the deployed Worker as the webhook."""
import getpass
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import urllib.parse

os.chdir(Path(__file__).resolve().parent)
base = input("Your deployed https://...workers.dev URL: ").strip().rstrip("/")
parsed = urllib.parse.urlsplit(base)
if (parsed.scheme != "https" or not parsed.hostname or not parsed.hostname.endswith(".workers.dev")
        or parsed.netloc != parsed.hostname or parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("Enter the HTTPS workers.dev origin printed by Wrangler.")
token = os.getenv("BOT_TOKEN") or getpass.getpass("Telegram bot token (hidden): ").strip()
if not re.fullmatch(r"[0-9]+:[A-Za-z0-9_-]+", token):
    raise SystemExit("Invalid Telegram token format.")
secret = secrets.token_urlsafe(32)


def telegram(method, payload):
    conn = http.client.HTTPSConnection("api.telegram.org", timeout=30)
    try:
        conn.request("POST", f"/bot{token}/{method}", json.dumps(payload), {"Content-Type":"application/json"})
        result = json.load(conn.getresponse())
    finally:
        conn.close()
    if not result.get("ok"):
        raise SystemExit(f"Telegram rejected {method}: {result.get('description')}")
    return result["result"]


bot = telegram("getMe", {})
for key, value in [("BOT_TOKEN",token),("WEBHOOK_SECRET",secret)]:
    subprocess.run(["npx","wrangler@4","secret","put",key], input=value, text=True, check=True)
url = base + "/telegram"
telegram("setWebhook", {"url":url, "secret_token":secret, "max_connections":1,
                        "allowed_updates":["message","callback_query"]})
if telegram("getWebhookInfo", {})["url"] != url:
    raise SystemExit("Webhook verification failed.")
print(f"Connected @{bot['username']}. Open Telegram and send /start.")
