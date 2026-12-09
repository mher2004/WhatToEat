"""Build Telegram menu pages offline using the same prices and shopping optimizer as the CLI."""
import hashlib
import json
import random
import sqlite3
from functools import lru_cache
from pathlib import Path

from plan import load_recipes
from rotation import rotated_options
from shop import build_catalog, load_info, shopping, fmt_amount

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "cloud" / "assets"
PRESETS = {"a": ["breakfast", "lunch", "dinner"], "ld": ["lunch", "dinner"],
           "l": ["lunch"], "d": ["dinner"]}
BUDGETS = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000]
LABEL = {"breakfast": "Նախաճաշ", "lunch": "Ճաշ", "dinner": "Ընթրիք"}
UNITS = {"g":"գ", "ml":"մլ", "pc":"հատ"}


def write(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def build():
    db = ROOT / "whattoeat.db"
    con = sqlite3.connect(db)
    info = load_info(con)
    catalog = build_catalog(con, info)
    yields = dict(con.execute("SELECT id,servings FROM recipes"))
    date = con.execute("SELECT MAX(scraped_at) FROM prices").fetchone()[0]
    # Any catalog or rendering change invalidates buttons from an older deployment.
    h = hashlib.sha256(db.read_bytes())
    for path in ("build_cloud.py", "rotation.py", "plan.py", "cost.py", "shop.py"):
        h.update((ROOT/path).read_bytes())
    version = h.hexdigest()[:10]
    for people in range(1, 7):
        recipes = load_recipes(con, people, "p25", "hy")

        @lru_cache(maxsize=2048)
        def render(ids):
            combo = [recipes[rid] for rid in ids]
            cart = shopping(catalog, info, combo)
            lines = []
            for item in cart["lines"]:
                basis = item["basis"]
                need = fmt_amount(item["need"], basis, UNITS)
                buy = (fmt_amount(item["need"] + item["leftover"], basis, UNITS) if item["loose"]
                       else f'{item["n"]:g} × {fmt_amount(item["pack"], basis, UNITS)}')
                lines.append(f'• {item["label"]} ({need}) — {buy} {item["name"]} · {item["cost"]:.0f} ֏')
            if cart["pantry"]:
                lines.append("Տանը կա՝ " + ", ".join(info[i][0] for i in cart["pantry"]))
            if cart["unpriced"]:
                lines.append("Գին չկա՝ " + ", ".join(info[i][0] for i in cart["unpriced"]))
            lines.append(f'Խանութում՝ մոտ {cart["pay"]} ֏։ Մնացորդի արժեքը՝ մոտ {cart["leftover_value"]} ֏։')
            return {"ids": ids, "pay": cart["pay"], "shop": "\n".join(lines)}

        for rid, r in recipes.items():
            parts = [f'{r["name"]} · {people} հոգի', ", ".join(
                f'{info[i][0]}՝ {q:g} {UNITS[u]}' for i,q,u,_ in r["lines"])]
            if people != yields[rid]:
                parts.append(f'Քայլերի մեջ նշված չափերը սկզբնական՝ {yields[rid]} հոգու համար են։ Օգտագործեք վերևի չափերը։')
            parts.extend(f"{j}. {s}" for j,s in enumerate(r["steps"],1))
            write(ASSETS / f"recipes/{people}/{rid}.json", "\n".join(parts))

        for preset, meals in PRESETS.items():
            for budget in BUDGETS:
                key = f"{people}-{preset}-{budget}"
                rng = random.Random(version + key)
                history = []
                rounds = 32
                for page in range(rounds):
                    options = rotated_options(recipes, meals, budget, history, rng)
                    if not options:
                        rounds = 0
                        break
                    data = []
                    for combo in options:
                        cart = render(tuple(r["id"] for r in combo))
                        eaten = sum(r["cost"] for r in combo)
                        assert eaten <= budget
                        detail = "\n".join(f'{LABEL[m]}՝ {r["name"]} ({r["cost"]} ֏)' for m,r in zip(meals,combo))
                        data.append({**cart, "summary": f'{detail}\nՈւտելիք՝ {eaten} ֏ · խանութում՝ մոտ {cart["pay"]} ֏'})
                    write(ASSETS / key / f"{page}.json", data)
                    if len(options) < 3:
                        rounds = 1
                        break
                write(ASSETS / key / "index.json", rounds)
        print(f"Built menus for {people} people", flush=True)
    write(ASSETS / "version.json", {"id":version, "date":date})
    con.close()


if __name__ == "__main__":
    build()
