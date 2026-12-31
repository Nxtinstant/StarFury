"""Export numbers the web game must share with the PC game: shop catalogue, ship engine nozzles, config tables.
Run from the PC game folder:  python /path/to/export_data.py <out dir>"""
import json, os, sys
sys.path.insert(0, os.getcwd())
from starfury import shop, sprites, config as C
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
items = [dict(id=i.id, cat=i.cat, name=i.name, price=i.price, desc=i.desc, data=i.data) for i in shop.ITEMS]
noz = [{"p": sprites.nozzles(i)[0], "d": sprites.nozzles(i)[1]} for i in range(len(sprites.BANK))]
data = dict(items=items, defaults=shop.DEFAULTS, nozzles=noz, bank=[float(b) for b in sprites.BANK], units=sprites.UNITS,
            boss_units=sprites.BOSS_UNITS, boss_yaw=[float(b) for b in sprites.BOSS_YAW], stages=C.STAGES, quality=C.QUALITY)
json.dump(data, open(os.path.join(out, "data.json"), "w"), separators=(",", ":"), default=list)
print(len(items), "items;", noz[4])
