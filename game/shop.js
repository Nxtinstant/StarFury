// Port of shop.loadout(): what the player ship is built from, given what is owned and equipped.
export function makeLoadout(data, owned = [], equipped = {}) {
  const by = Object.fromEntries(data.items.map((i) => [i.id, i])), def = data.defaults, own = new Set(owned);
  const eq = {}; for (const c of Object.keys(def)) eq[c] = (equipped[c] && (own.has(equipped[c]) || equipped[c] === def[c])) ? equipped[c] : def[c];
  const best = {}; for (const id of owned) { const it = by[id]; if (it && it.cat === "upgrade") best[it.data.key] = Math.max(best[it.data.key] || 0, it.data.value); }
  return {
    paint: by[eq.paint].data, flame: by[eq.flame].data, bolt: by[eq.bolt].data, weapon: by[eq.weapon].data,
    speed: 1 + (best.speed || 0) / 100, hull: 100 + (best.hull || 0), bombs: 3 + (best.bombs || 0), rate: 1 / (1 + (best.rate || 0) / 100),
    power: Math.min(3, 1 + (best.power || 0)), regen: (best.regen || 0) / 10, inv: 1 + (best.inv || 0) / 100, salvage: 1 + (best.salvage || 0) / 100, ids: eq,
  };
}
