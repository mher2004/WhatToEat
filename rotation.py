"""Prefer the least recently offered dishes, with budget and meal slots as hard constraints."""
import random


def rotated_options(recipes, meals, budget, history, rng=None):
    rng = rng or random.SystemRandom()
    pools = [[r for r in recipes.values() if meal in r["meals"] and "side" not in r["tags"]
              and r["cost"] <= budget] for meal in meals]
    if any(not pool for pool in pools):
        return []
    floors = [sum(min(r["cost"] for r in pool) for pool in pools[i:]) for i in range(len(pools)+1)]
    if floors[0] > budget:
        return []
    shown = set()
    result = []
    for _ in range(3):
        rank = {rid: n for n, rid in enumerate(history)}
        for pool in pools:
            pool.sort(key=lambda r: (rank.get(r["id"], -1), rng.random()))

        def choose(slot, money, ids):
            if slot == len(pools):
                return ids if ids not in shown else None
            for dish in pools[slot]:
                rid = dish["id"]
                left = money - dish["cost"]
                if rid in ids or left < floors[slot+1]:
                    continue
                found = choose(slot+1, left, ids+(rid,))
                if found is not None:
                    return found
            return None

        ids = choose(0, budget, ())
        if ids is None:
            break
        shown.add(ids)
        history[:] = [rid for rid in history if rid not in ids] + list(ids)
        result.append(tuple(recipes[rid] for rid in ids))
    return result
