#!/usr/bin/env python3
"""Stop bad data going live: run after update_snow.py, before saving. Exits with an error if anything looks wrong."""
import gzip, json, shutil, subprocess, sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parent.parent / "data"
read = lambda name: np.frombuffer(gzip.decompress((DATA / name).read_bytes()), "u1")
meta = json.loads((DATA / "meta.json").read_text())
size, days, peaks = meta["rows"] * meta["cols"], len(meta["days"]), meta["peaks"]
wrong = []

for name, want in {"snow.bin": size * (2 + days), "amounts.bin": size * 2 * days, "tops.bin": peaks * (1 + 4 * days),
                   "ratings.bin": peaks * 3 * (4 + days), "ground.bin": size * (3 + days),
                   "hours.bin": (size + peaks) * days,
                   **{f"lying/day{k}.bin": (size + 2 * peaks) * 2 for k in range(days)},
                   **{f"falling/now{k}.bin": size + peaks for k in range(meta["falling"])},
                   **{f"air/now{k}.bin": size for k in range(meta["falling"])}, **{f"air/day{k}.bin": size * 2 for k in range(days)}}.items():
    got = len(read(name))
    if got != want:
        wrong.append(f"{name} has {got} values, not {want}")

if meta.get("hourly"):
    h, b = meta["hourly"], read("hourly.bin")
    places, steps = h["squares"] + h["summits"], sum(n for _, _, n in h["days"])
    if len(b) != places * (4 + 2 * steps) or len(h["days"]) != days or any(first + size * n != 24 for first, size, n in h["days"]):
        wrong.append("the rain and snow by the hour is the wrong size")
    else:
        fall = (b[places * 4:].astype(float) / 20) ** 2
        if not .005 < fall.mean() < 8:
            wrong.append(f"the rain and snow by the hour averages {fall.mean():.3f}")
        print("by the hour: " + ", ".join(f"{n} x {size} h" for _, size, n in h["days"]))

age = (datetime.now(timezone.utc) - datetime.fromisoformat(meta["run"])).total_seconds() / 3600
if not 0 <= age < 54:
    wrong.append(f"the forecast is {age:.0f} hours old")
if not wrong:
    grid = read("snow.bin").reshape(-1, size)
    land = grid[0] != 255
    lying, chance = (grid[1][land] >= 20).mean(), grid[2:, land]
    if not .03 < lying < .7:
        wrong.append(f"{lying:.0%} of land has lying snow")
    if chance.max() > 100 or not .0005 < (chance >= 50).mean() < .6:
        wrong.append("the chances of snow look wrong")
    # the end of the first day should still look much like now, and bare ground can't end up with more than snowy ground
    ahead = read("lying/day0.bin").reshape(2, -1)
    if abs((ahead[0][:size][land] >= 20).mean() - lying) > .1 or (ahead[1] > ahead[0].astype(int) + 1).any():
        wrong.append("the snow lying in the days ahead looks wrong")
    air = np.concatenate([read(f"air/now{k}.bin") for k in range(meta["falling"])] + [read(f"air/day{k}.bin") for k in range(days)])
    air = np.cumsum(air.reshape(-1, meta["cols"]), 1, dtype="u1").reshape(-1, size)[:, land].astype(int) - 100
    if air.min() < -85 or air.max() > 58 or not -5 < np.median(air) < 25:
        wrong.append(f"temperatures run from {air.min()} to {air.max()}")
    print(f"forecast {meta['run'][:10]}, snow lying on {lying:.0%} of land, likely on {(chance >= 50).mean():.0%}")
if wrong:
    sys.exit("Not saved: " + "; ".join(wrong))

# The pages for each place come from the same data. Yesterday's stay if this fails: they carry their own date
if not shutil.which("node") or subprocess.run(["node", str(DATA.parent / "tools/build_pages.mjs")]).returncode:
    print("::warning::The pages for each place were not updated")
