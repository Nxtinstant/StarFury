"""Export every 3D model of the PC game (ships, bosses, rocks, crystals) as one binary file for the browser.

Corner layout, 16 bytes: x y z (float32) | nx ny nz (int8, normalised) | material (uint8).
Run from the folder that holds the starfury package:  python tools/export_meshes.py <starfury-folder> <out-folder>
"""
import json, struct, sys
from pathlib import Path
import numpy as np

src, out = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(src))
from starfury import hulls as hl, shipmodels as sm, procgen as pg, sprites as sp

UN = sp.UNITS
meshes, blob = {}, bytearray()


def add(name, part, **meta):
    t = part.t
    P = part.v[t].reshape(-1, 3).astype("<f4")
    N = np.clip(np.round(part.n[t].reshape(-1, 3) * 127), -127, 127).astype("i1")
    M = np.repeat(part.fmat.astype("u1"), 3)
    rec = np.zeros(len(P), dtype=[("p", "<f4", 3), ("n", "i1", 3), ("m", "u1")])
    rec["p"], rec["n"], rec["m"] = P, N, M
    meshes[name] = dict(first=len(blob) // 16, count=int(len(P)), ext=float(np.abs(part.v).max()) + 1e-6, **meta)
    blob.extend(rec.tobytes())


pal = {"player": ((.30, .32, .38), (.04, .5, .9), (.55, 1.25, 2.8)), "raider": ((.20, .20, .23), (.65, .05, .04), (2.8, .45, .12)), **sm.ENEMY_PALETTES}
for name, builder in (("player", hl.build_player), ("raider", hl.build_raider), ("interceptor", hl.build_interceptor),
                      ("bomber", hl.build_bomber), ("sniper", hl.build_sniper)):
    b, a, g = pal[name]
    add(name, hl.fit(builder(), UN[name] * .47), kind="hull", base=b, accent=a, glow=g, stripe=0)
for i in range(8):
    b, a, g = hl.BOSS_PALETTES[i]
    add(f"boss{i}", hl.fit(hl.build_boss(i), sm.BOSS_UNITS[i] * .47), kind="hull", base=b, accent=a, glow=g, stripe=1)
for v in range(3):
    add(f"asteroid{v}", sm.build_asteroid(v + 1), kind="rock")
add("crystal", sm.build_crystal(), kind="crystal")
out.mkdir(parents=True, exist_ok=True)
(out / "meshes.bin").write_bytes(bytes(blob))
(out / "meshes.json").write_text(json.dumps(meshes, separators=(",", ":")))
print({k: v["count"] // 3 for k, v in meshes.items()}, len(blob) // 1024, "KiB")
