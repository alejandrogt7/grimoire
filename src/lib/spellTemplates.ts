import { AbilityKey, Spell } from "@/types/game";

export type SpellTemplateShape = "single" | "sphere" | "cone" | "line" | "self";

export interface SpellTacticalMeta {
  shape: SpellTemplateShape;
  rangeFt: number;
  radiusFt: number; // for sphere
  lengthFt: number; // for cone / line
  isHealing: boolean;
  saveAbility?: AbilityKey;
  surfaceCreated?: "fire" | "grease" | "water";
  color: string;
  /** Never misses (Magic Missile): no attack roll, straight to damage. */
  autoHit: boolean;
  /** Area without damage dice: only a saving throw and an effect (Grease knocks prone, Web restrains). */
  controlCondition?: "prone" | "restrained";
  /** No damage, no area, no healing (Shield, Misty Step): resolved by describing it in the chat. */
  narrativeOnly: boolean;
}

export function inferSpellTacticalMeta(spell: Spell): SpellTacticalMeta {
  const text = `${spell.name} ${spell.description} ${spell.range} ${spell.school}`.toLowerCase();

  // Parse range in feet (supports "60 pies", "120 ft", "Toque", "Personal", etc.)
  let rangeFt = 60;
  const ftMatch = (spell.range || "").match(/(\d+)\s*(?:pies|ft|feet)/i);
  if (ftMatch) {
    rangeFt = parseInt(ftMatch[1], 10);
  } else if (/toque|touch|cuerpo/i.test(spell.range || "")) {
    rangeFt = 5;
  } else if (/personal|self|propio/i.test(spell.range || "")) {
    rangeFt = 0;
  }

  const isHealing = /curar|sanar|heal|palabra de curaci|restore|restaur/i.test(text);

  // Detect AoE shape
  let shape: SpellTemplateShape = "single";
  let radiusFt = 0;
  let lengthFt = 0;

  // Sizes written in the description win ("cono de 60 pies", "línea de 100 pies", "radio de 20 pies")
  const sizeFt = (re: RegExp) => {
    const m = text.match(re);
    return m ? parseInt(m[1], 10) : 0;
  };
  if (/cono|cone|manos ardientes|burning hands|rociada|spray|aliento/i.test(text)) {
    shape = "cone";
    lengthFt = sizeFt(/(?:cono|cone)[^\d.]{0,12}(\d+)\s*(?:pies|ft)/) || 15;
    rangeFt = 0;
  } else if (/l[ií]nea|line|rel[aá]mpago|lightning bolt|rayo de rel/i.test(text)) {
    shape = "line";
    lengthFt = sizeFt(/(?:l[ií]nea|line)[^\d.]{0,12}(\d+)\s*(?:pies|ft)/) || (/rel[aá]mpago|lightning/i.test(text) ? 100 : 30);
    rangeFt = 0;
  } else if (
    /esfera|sphere|cilindro|cylinder|bola de fuego|fireball|explosi|onda atronadora|thunderwave|dormir|sleep|nube|cloud|telara[nñ]a|web|grasa|grease|estallido/i.test(
      text
    )
  ) {
    shape = "sphere";
    radiusFt =
      sizeFt(/radio[^\d.]{0,12}(\d+)\s*(?:pies|ft)/) ||
      sizeFt(/(\d+)\s*(?:pies|ft)\s*(?:de\s*)?(?:radio|radius)/) ||
      (/bola de fuego|fireball|dormir|sleep/i.test(text) ? 20 : 10);
    if (rangeFt === 0) rangeFt = 30;
  } else if (rangeFt === 0 && isHealing) {
    shape = "self";
  }

  // Detect save ability if AoE or save-based
  let saveAbility: AbilityKey | undefined;
  if (/destreza|dexterity|des\b|fuego|fireball|manos ardientes|rel[aá]mpago|grasa/i.test(text)) {
    saveAbility = "dex";
  } else if (/constituci[oó]n|constitution|con\b|veneno|onda atronadora|fr[ií]o/i.test(text)) {
    saveAbility = "con";
  } else if (/sabidur[ií]a|wisdom|sab\b|miedo|hechiz|encant|burla/i.test(text)) {
    saveAbility = "wis";
  } else if (shape !== "single" && !isHealing) {
    saveAbility = "dex";
  }

  let surfaceCreated: "fire" | "grease" | "water" | undefined;
  if (/bola de fuego|fireball|manos ardientes|burning hands|fuego|llama/i.test(text) && shape !== "single") {
    surfaceCreated = "fire";
  } else if (/grasa|grease|aceite/i.test(text)) {
    surfaceCreated = "grease";
  }

  let color = "#a78bfa"; // arcane violet
  if (isHealing) color = "#34d399";
  else if (/fuego|fire|llama|ardiente|flame/i.test(text)) color = "#f97316";
  else if (/rayo|rel[aá]mpago|trueno|lightning|thunder/i.test(text)) color = "#38bdf8";
  else if (/fr[ií]o|hielo|escarcha|frost|cold/i.test(text)) color = "#67e8f9";
  else if (/veneno|acido|[aá]cido|poison|acid/i.test(text)) color = "#84cc16";
  else if (/necro|sombra|oscur|maldici/i.test(text)) color = "#e879f9";

  return {
    shape,
    rangeFt,
    radiusFt,
    lengthFt,
    isHealing,
    saveAbility,
    surfaceCreated,
    color,
    autoHit: shape === "single" && /proyectil m[aá]gico|magic missile|infalible|autom[aá]ticamente/i.test(text),
    controlCondition:
      shape !== "single" && !spell.damageDice && !isHealing
        ? /telara[nñ]a|web|apresad|restrain|enred|entangle/i.test(text)
          ? "restrained"
          : /grasa|grease|derribad|prone|resbal/i.test(text)
            ? "prone"
            : undefined
        : undefined,
    narrativeOnly: shape === "single" && !spell.damageDice && !isHealing,
  };
}

/**
 * Returns all grid coordinates (x, y) covered by a spell template.
 */
export function getSpellAffectedTiles(params: {
  shape: SpellTemplateShape;
  casterX: number;
  casterY: number;
  targetX: number;
  targetY: number;
  radiusFt: number;
  lengthFt: number;
  cols: number;
  rows: number;
}): Array<{ x: number; y: number }> {
  const { shape, casterX, casterY, targetX, targetY, radiusFt, lengthFt, cols, rows } = params;
  const tiles: Array<{ x: number; y: number }> = [];

  if (shape === "self") {
    return [{ x: casterX, y: casterY }];
  }
  if (shape === "single") {
    if (targetX >= 0 && targetX < cols && targetY >= 0 && targetY < rows) {
      return [{ x: targetX, y: targetY }];
    }
    return [];
  }

  if (shape === "sphere") {
    const rTiles = Math.max(1, radiusFt / 5);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const dist = Math.hypot(x - targetX, y - targetY);
        if (dist <= rTiles + 0.35) {
          tiles.push({ x, y });
        }
      }
    }
    return tiles;
  }

  const dx = targetX - casterX;
  const dy = targetY - casterY;
  const aimAngle = Math.atan2(dy, dx);
  const lenTiles = Math.max(2, lengthFt / 5);

  if (shape === "cone") {
    const halfCone = Math.PI / 5; // ~36 deg half-angle (classic 5e 53-72 deg cone feel)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (x === casterX && y === casterY) continue;
        const d = Math.hypot(x - casterX, y - casterY);
        if (d > lenTiles + 0.35) continue;
        const ang = Math.atan2(y - casterY, x - casterX);
        let diff = Math.abs(ang - aimAngle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff <= halfCone) {
          tiles.push({ x, y });
        }
      }
    }
    return tiles;
  }

  if (shape === "line") {
    const ux = Math.cos(aimAngle);
    const uy = Math.sin(aimAngle);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (x === casterX && y === casterY) continue;
        const px = x - casterX;
        const py = y - casterY;
        const proj = px * ux + py * uy;
        if (proj < 0.5 || proj > lenTiles + 0.4) continue;
        const perp = Math.abs(px * -uy + py * ux);
        if (perp <= 0.65) {
          tiles.push({ x, y });
        }
      }
    }
    return tiles;
  }

  return tiles;
}
