#!/usr/bin/env python3
"""Pack what the page needs of peaks.bin and places.bin into data/summits.bin and data/towns.bin, about half and three quarters the size.
Run by build_mountains.py and build_static.py. app.js unpacks them in readData().

summits.bin: for n peaks, the step from the last one's cell (2 bytes), the offset from the corner of its square in hundredths of a degree
(latitude, longitude: 1 signed byte each), the change in height from the last one, and the height above the ground (2 signed bytes each);
low bytes come before high bytes. Then the names, a line each. towns.bin: a line each of names, countries, regions, latitudes, longitudes."""
import gzip
from pathlib import Path

import numpy as np

DATA = Path(__file__).parent.parent / "data"
lines = lambda name: [l.split("\t") for l in gzip.decompress((DATA / name).read_bytes()).decode().split("\n")]
save = lambda name, b: (DATA / name).write_bytes(gzip.compress(b, 9, mtime=0))


def main():
    cell, lat, lon, high, ground, names = zip(*lines("peaks.bin"))
    cell, high, ground = (np.array(a, int) for a in (cell, high, ground))
    down = np.round(np.array(lat, float) * 100).astype(int) - (9000 - cell // 1440 * 25)
    along = (np.round(np.array(lon, float) * 100).astype(int) - (-18000 + cell % 1440 * 25) + 18000) % 36000 - 18000
    step = np.diff(cell, prepend=0)
    assert step.min() >= 0 and step.max() < 65536 and max(abs(down).max(), abs(along).max()) < 128
    two = lambda a: (lambda b: b[:, 0].tobytes() + b[:, 1].tobytes())(a.astype("<u2" if a is step else "<i2").view(np.uint8).reshape(-1, 2))
    save("summits.bin", two(step) + down.astype(np.int8).tobytes() + along.astype(np.int8).tobytes()
         + two(np.diff(high, prepend=0)) + two(high - ground) + "\n".join(names).encode())
    save("towns.bin", "\n".join("\t".join(c) for c in list(zip(*lines("places.bin")))[:5]).encode())


if __name__ == "__main__":
    main()
