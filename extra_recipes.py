"""Additional two-serving recipes. One row per dish, quantities in grams unless marked."""
from pathlib import Path

EXTRA = []
EXTRA_HY = {}
for row in Path(__file__).with_name("extra_recipes.txt").read_text(encoding="utf-8").splitlines():
    if not row or row.startswith("#"):
        continue
    rid, en, hy, slots, minutes, items, steps, translated = row.split("|")
    ingredients = []
    for item in items.split():
        key, amount = item.split(":")
        unit = "pc" if amount.endswith("pc") else "ml" if amount.endswith("ml") else "g"
        qty = int(amount.removesuffix(unit))
        ingredients.append((key, qty, unit, key in {"salt", "sunflower_oil", "black_pepper"}))
    meals = [{"b": "breakfast", "l": "lunch", "d": "dinner"}[s] for s in slots]
    EXTRA.append(dict(id=rid, name=en, name_hy=hy, meals=meals, servings=2, minutes=int(minutes),
                      difficulty=1 if int(minutes)<=25 else 2, tags=[], ingredients=ingredients,
                      steps=steps.split("~")))
    EXTRA_HY[rid] = (hy, translated.split("~"))
