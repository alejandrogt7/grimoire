/**
 * Applies the Referee's improvised tactics to the board: moving pieces to named places of the map
 * ("toFeature": "tejado") or next to someone ("toward": "Bandido 1"), and transforming the map
 * (breaking, igniting, toppling…). Pure: takes a CombatState, returns events, mutates the given clone.
 */
import { BattlemapSurfaceType, Combatant, CombatState } from "@/types/game";
import {
  findNearestOpenTile,
  GridCoord,
  nearestTile,
  refreshUnitElevation,
  resolveMapTargetTiles,
  syncZoneFromGrid,
} from "./battlemap";
import {
  groundElevationAt,
  normalizeMapText,
  PROP_CATALOG,
  propTags,
  terrainAt,
  terrainInfoAt,
} from "./battlemapCore";

export interface CombatantMove {
  name: string;
  toFeature?: string;
  toward?: string;
  x?: number;
  y?: number;
}

export type MapChangeEffect = "destroy" | "ignite" | "topple" | "extinguish" | "grease" | "flood" | "rubble";

export interface MapChange {
  target: string;
  near?: string;
  effect: MapChangeEffect;
}

const PLAYER_ALIASES = /^(jugador|player|yo|el jugador|pj|personaje)$/;

export function findCombatantByName(combat: CombatState, name: string): Combatant | undefined {
  const q = normalizeMapText(name);
  if (!q) return undefined;
  if (PLAYER_ALIASES.test(q)) return combat.combatants.find((c) => c.kind === "player");
  const living = combat.combatants.filter((c) => c.currentHp > 0);
  return (
    living.find((c) => normalizeMapText(c.name) === q) ||
    living.find((c) => normalizeMapText(c.name).includes(q) || q.includes(normalizeMapText(c.name))) ||
    combat.combatants.find((c) => normalizeMapText(c.name) === q)
  );
}

function occupied(combat: CombatState, x: number, y: number, ignoreId: string) {
  return combat.combatants.some((c) => c.id !== ignoreId && c.currentHp > 0 && c.x === x && c.y === y);
}

export function applyCombatantMoves(combat: CombatState, moves: CombatantMove[]): string[] {
  const map = combat.battlemap;
  if (!map) return [];
  const events: string[] = [];

  for (const mv of moves) {
    const unit = findCombatantByName(combat, mv.name);
    if (!unit) continue;
    const from: GridCoord = { x: unit.x ?? 0, y: unit.y ?? 0 };
    let dest: GridCoord | null = null;
    let where = "";

    if (mv.toward) {
      const other = findCombatantByName(combat, mv.toward);
      if (other && typeof other.x === "number" && typeof other.y === "number") {
        dest = findNearestOpenTile(map, combat.combatants, other.x, other.y, unit.id, {
          sameElevationAs: groundElevationAt(map, other.x, other.y),
        });
        where = `junto a ${other.name}`;
      }
    }

    if (!dest && mv.toFeature) {
      const tiles = resolveMapTargetTiles(map, mv.toFeature).filter((t) => !occupied(combat, t.x, t.y, unit.id));
      // Standing on a climbable object (table, cart, counter) or on walkable terrain of that name
      const candidates = tiles.filter((t) =>
        t.prop
          ? propTags(t.prop).includes("climbable") || !t.prop.blocksMovement
          : terrainInfoAt(map, t.x, t.y).walkable
      );
      const pick = nearestTile(candidates, from);
      if (pick) {
        dest = { x: pick.x, y: pick.y };
        where = pick.prop
          ? `sobre ${(PROP_CATALOG[pick.prop.type]?.label || pick.prop.type).toLowerCase()}`
          : `a ${terrainInfoAt(map, pick.x, pick.y).label.toLowerCase()}`;
      } else if (tiles.length) {
        // Not standable (a wall, the river): end up next to it
        const near = nearestTile(tiles, from)!;
        dest = findNearestOpenTile(map, combat.combatants, near.x, near.y, unit.id);
        where = `junto a ${mv.toFeature}`;
      }
    }

    if (!dest && typeof mv.x === "number" && typeof mv.y === "number") {
      dest = findNearestOpenTile(map, combat.combatants, mv.x - 1, mv.y - 1, unit.id);
      where = `a (${dest.x + 1},${dest.y + 1})`;
    }

    if (!dest || (dest.x === unit.x && dest.y === unit.y)) continue;
    unit.facing = Math.atan2(dest.x - from.x, dest.y - from.y);
    unit.x = dest.x;
    unit.y = dest.y;
    refreshUnitElevation(map, unit);
    events.push(`↪️ ${unit.name} se coloca ${where}${unit.elevation ? ` (altura ${unit.elevation * 10} pies)` : ""}.`);
  }

  for (const c of combat.combatants) c.zone = syncZoneFromGrid(combat, c);
  return events;
}

function paint(combat: CombatState, center: GridCoord, radius: number, type: BattlemapSurfaceType) {
  const map = combat.battlemap!;
  const surfaces = map.surfaces || (map.surfaces = []);
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const x = center.x + dx;
      const y = center.y + dy;
      if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) continue;
      if (!terrainInfoAt(map, x, y).walkable) continue;
      const i = surfaces.findIndex((s) => s.x === x && s.y === y);
      if (i >= 0) surfaces[i].type = type;
      else surfaces.push({ id: `${type}-${x}-${y}-${surfaces.length}`, type, x, y });
    }
}

function clearSurface(combat: CombatState, center: GridCoord, radius: number, type: BattlemapSurfaceType) {
  const map = combat.battlemap!;
  map.surfaces = (map.surfaces || []).filter(
    (s) => !(s.type === type && Math.max(Math.abs(s.x - center.x), Math.abs(s.y - center.y)) <= radius)
  );
}

export function applyMapChanges(combat: CombatState, changes: MapChange[]): string[] {
  const map = combat.battlemap;
  if (!map) return [];
  const events: string[] = [];
  const player = combat.combatants.find((c) => c.kind === "player");

  for (const ch of changes) {
    const anchorUnit = (ch.near && findCombatantByName(combat, ch.near)) || player;
    const anchor: GridCoord = { x: anchorUnit?.x ?? 0, y: anchorUnit?.y ?? 0 };
    const tiles = resolveMapTargetTiles(map, ch.target);
    const hit = nearestTile(tiles, anchor);
    // Effects on the floor (grease, water, fire…) may target a person rather than an object
    const center: GridCoord = hit ? { x: hit.x, y: hit.y } : anchor;
    const prop = hit?.prop;
    const name = prop ? (PROP_CATALOG[prop.type]?.label || prop.type).toLowerCase() : ch.target;
    const removeProp = () => {
      if (!prop) return;
      map.props = map.props.filter((p) => p.id !== prop.id);
    };

    switch (ch.effect) {
      case "destroy": {
        if (prop) {
          removeProp();
          if (prop.blocksMovement) paint(combat, center, 0, "difficult");
          events.push(`💥 ${name} queda destrozado: deja escombros (terreno difícil).`);
        } else if (hit && terrainAt(map, hit.x, hit.y) === "#") {
          const terrain = [...(map.terrain || [])];
          const row = terrain[hit.y].split("");
          row[hit.x] = ":";
          terrain[hit.y] = row.join("");
          map.terrain = terrain;
          events.push(`🧱 El muro se derrumba y abre un paso entre escombros.`);
        }
        break;
      }
      case "ignite": {
        const flammable = prop ? propTags(prop).includes("flammable") : true;
        if (prop && flammable) removeProp();
        paint(combat, center, flammable ? 1 : 0, "fire");
        events.push(`🔥 ${prop ? `${name} arde` : "Las llamas prenden"}: fuego alrededor de (${center.x + 1},${center.y + 1}).`);
        break;
      }
      case "topple": {
        if (prop) removeProp();
        // Falls towards the anchor (usually the victim)
        const dx = Math.sign(anchor.x - center.x);
        const dy = Math.sign(anchor.y - center.y);
        const landing = { x: center.x + dx, y: center.y + dy };
        paint(combat, center, 0, "difficult");
        if (landing.x !== center.x || landing.y !== center.y) paint(combat, landing, 0, "difficult");
        if (prop && propTags(prop).includes("fire_source")) paint(combat, landing, 0, "fire");
        events.push(`🪓 ${name} se viene abajo con estrépito sobre (${landing.x + 1},${landing.y + 1}).`);
        break;
      }
      case "extinguish":
        clearSurface(combat, center, 1, "fire");
        events.push(`💨 Las llamas se apagan cerca de (${center.x + 1},${center.y + 1}).`);
        break;
      case "grease":
        paint(combat, center, 1, "grease");
        events.push(`🛢️ El suelo queda resbaladizo alrededor de (${center.x + 1},${center.y + 1}).`);
        break;
      case "flood":
        paint(combat, center, 1, "water");
        events.push(`💧 El agua encharca el suelo alrededor de (${center.x + 1},${center.y + 1}).`);
        break;
      case "rubble":
        paint(combat, center, 1, "difficult");
        events.push(`🪨 Cascotes y restos cubren el suelo alrededor de (${center.x + 1},${center.y + 1}).`);
        break;
    }
  }

  for (const c of combat.combatants) refreshUnitElevation(map, c);
  return events;
}
