import { CampaignBundle, ChatMessage, RollResult } from "@/types/game";

/**
 * The hero's diary and numbers, read from what the game already keeps: the chronicle's messages
 * (combat events, rolls, state changes), the chapters, quests, people and places.
 * Nothing is stored apart, so undoing a turn also undoes its numbers, and old games get their history too.
 */

export interface HeroStats {
  play: {
    sessions: number;
    minutes: number;
    actions: number;
    oocQuestions: number;
    wordsNarrated: number;
    firstPlayed: string | null;
    lastPlayed: string | null;
  };
  world: {
    day: number | null;
    placesKnown: number;
    peopleKnown: number;
    friends: number;
    foes: number;
    questsCompleted: number;
    questsActive: number;
    questsFailed: number;
    chapters: number;
  };
  combat: {
    fights: number;
    victories: number;
    kills: number;
    damageDealt: number;
    damageTaken: number;
    timesDowned: number;
    bestHit: { amount: number; text: string } | null;
    foesDefeated: Array<{ name: string; count: number }>;
  };
  dice: {
    d20Rolls: number;
    nat20: number;
    nat1: number;
    average: number | null;
    checks: number;
    checksPassed: number;
  };
  hero: { level: number; xp: number; gold: number };
}

export type DiaryKind =
  | "start"
  | "chapter"
  | "place"
  | "person"
  | "quest"
  | "step"
  | "victory"
  | "downed"
  | "level";

export interface DiaryEntry {
  at: string;
  kind: DiaryKind;
  title: string;
  text?: string;
}

export interface DiarySession {
  number: number;
  startedAt: string;
  entries: DiaryEntry[];
}

/** A break longer than this between two messages starts a new play session. */
const SESSION_GAP_MS = 40 * 60 * 1000;

/** Every event line a message carries: its text split on the chronicle's separators, plus its state changes. */
export function messageLines(m: ChatMessage): string[] {
  const lines = new Set<string>();
  for (const part of m.content.split(/\n| · /)) {
    const t = part.trim();
    if (t) lines.add(t);
  }
  for (const s of m.metadata?.stateChanges || []) {
    const t = s.trim();
    if (t) lines.add(t);
  }
  return [...lines];
}

const KILL_PATTERNS: Array<RegExp> = [
  // "⚔️ Espada larga contra Bandido 2 (17 vs CA 12): impactas por 9 cortante — ¡ABATIDO!"
  /contra (.+?) \(\d+ vs CA \d+\).*¡ABATIDO!/,
  // "🩸 Espada larga → Bandido 2: 9 de daño cortante — ¡ABATIDO!"
  /→ (.+?): .*¡ABATIDO!/,
  // "💀 ¡Bandido 2 cae derrotado por Proyectil mágico!" / "💀 ¡Lobo cae calcinado/derrotado!"
  /💀 ¡(.+?) cae /,
];

const DEALT_PATTERNS: Array<RegExp> = [
  /\): (?:¡CRÍTICO! )?impactas por (\d+)/,
  /^(?:🩸|✨) [^→]+ → [^:]+: (?:¡CRÍTICO! )?(\d+) de daño/,
  /^✨ [^→]+ → .*?-(\d+) PG/,
];

/** An enemy's blow that lands on the hero: no "a <target>" between the verb and the roll. */
const TAKEN_PATTERN =
  /^(?:⚔️|🏹|✨) .+? (?:ataca|dispara|lanza [^()]+?)(?: desde lo alto)?(?: \((?:Desventaja|Ventaja)\))? \(\d+ vs CA \d+\): (?:¡CRÍTICO! )?-(\d+) PG/;

function killTarget(line: string): string | null {
  for (const re of KILL_PATTERNS) {
    const m = line.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

/** "Bandido 2" and "Bandido 3" are both a "Bandido". */
export function foeKind(name: string): string {
  return name.replace(/\s+\d+$/, "").trim();
}

function groupFoes(names: string[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const n of names) {
    const k = foeKind(n);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

function foeList(names: string[]): string {
  return groupFoes(names)
    .map((f) => (f.count > 1 ? `${f.name} ×${f.count}` : f.name))
    .join(", ");
}

function isAction(m: ChatMessage): boolean {
  return m.role === "user" && !/^\/(ooc|roll|tirar|nota|note)\b/i.test(m.content.trim());
}

function wordCount(text: string): number {
  return (text.match(/\S+/g) || []).length;
}

function rollsOf(messages: ChatMessage[]): RollResult[] {
  const seen = new Set<string>();
  const out: RollResult[] = [];
  for (const m of messages) {
    const r = m.metadata?.rollResult;
    if (!r || seen.has(r.rollId)) continue;
    seen.add(r.rollId);
    out.push(r);
  }
  return out;
}

function sessionsOf(messages: ChatMessage[]): { count: number; minutes: number; starts: number[] } {
  const times = messages.map((m) => Date.parse(m.createdAt)).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  if (!times.length) return { count: 0, minutes: 0, starts: [] };
  const starts = [times[0]];
  let ms = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    if (gap > SESSION_GAP_MS) starts.push(times[i]);
    else ms += gap;
  }
  // A couple of minutes for reading the last message of each session.
  return { count: starts.length, minutes: Math.round(ms / 60000) + starts.length * 2, starts };
}

export function computeHeroStats(bundle: CampaignBundle): HeroStats {
  const messages = [...bundle.messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const sessions = sessionsOf(messages);

  let fights = 0;
  let victories = 0;
  let wonThisFight = false;
  let kills = 0;
  let damageDealt = 0;
  let damageTaken = 0;
  let timesDowned = 0;
  let bestHit: { amount: number; text: string } | null = null;
  const fallen: string[] = [];

  for (const m of messages) {
    if (m.role === "user") continue;
    const lines = messageLines(m);
    if (lines.some((l) => l.includes("¡Combate iniciado!"))) {
      fights++;
      wonThisFight = false;
    }
    if (!wonThisFight && lines.some((l) => l.includes("🏆"))) {
      victories++;
      wonThisFight = true;
    }
    if (lines.some((l) => /inconsciente \(0 PG\)/i.test(l))) timesDowned++;
    for (const line of lines) {
      const target = killTarget(line);
      if (target) {
        kills++;
        fallen.push(target);
      }
      for (const re of DEALT_PATTERNS) {
        const d = line.match(re);
        if (d) {
          const amount = Number(d[1]);
          damageDealt += amount;
          if (!bestHit || amount > bestHit.amount) bestHit = { amount, text: line.replace(/^\S+\s/, "") };
          break;
        }
      }
      const t = line.match(TAKEN_PATTERN) || line.match(/sufres (\d+) PG/);
      if (t) damageTaken += Number(t[1]);
    }
  }

  const rolls = rollsOf(messages);
  const d20 = rolls.filter((r) => /d20/i.test(r.diceFormula));
  const checks = d20.filter((r) => typeof r.success === "boolean");

  const dayMatch = (bundle.campaign.inWorldTime || "").match(/D[ií]a\s+(\d+)/i);
  const known = bundle.npcs.filter((n) => n.statblock?.discovered !== false);

  return {
    play: {
      sessions: sessions.count,
      minutes: sessions.minutes,
      actions: messages.filter(isAction).length,
      oocQuestions: messages.filter((m) => m.role === "user" && /^\/ooc\b/i.test(m.content.trim())).length,
      wordsNarrated: messages.filter((m) => m.role === "assistant").reduce((sum, m) => sum + wordCount(m.content), 0),
      firstPlayed: messages[0]?.createdAt ?? null,
      lastPlayed: messages[messages.length - 1]?.createdAt ?? null,
    },
    world: {
      day: dayMatch ? Number(dayMatch[1]) : null,
      placesKnown: bundle.locations.filter((l) => l.discovered !== false).length,
      peopleKnown: known.length,
      friends: known.filter((n) => n.status !== "dead" && (n.trust >= 40 || n.disposition >= 40)).length,
      foes: known.filter((n) => n.status !== "dead" && n.disposition <= -40).length,
      questsCompleted: bundle.quests.filter((q) => q.status === "completed").length,
      questsActive: bundle.quests.filter((q) => q.status === "active").length,
      questsFailed: bundle.quests.filter((q) => q.status === "failed").length,
      chapters: bundle.chapters.length,
    },
    combat: {
      fights: Math.max(fights, victories),
      victories,
      kills,
      damageDealt,
      damageTaken,
      timesDowned,
      bestHit,
      foesDefeated: groupFoes(fallen).slice(0, 8),
    },
    dice: {
      d20Rolls: d20.length,
      nat20: d20.filter((r) => r.critical === "nat20").length,
      nat1: d20.filter((r) => r.critical === "nat1").length,
      average: d20.length ? Math.round((d20.reduce((s, r) => s + r.chosenRoll, 0) / d20.length) * 10) / 10 : null,
      checks: checks.length,
      checksPassed: checks.filter((r) => r.success).length,
    },
    hero: { level: bundle.character.level, xp: bundle.character.xp, gold: bundle.character.gold },
  };
}

/** The story so far, session by session: places reached, people met, quests, fights won, chapters. */
export function buildDiary(bundle: CampaignBundle): DiarySession[] {
  const messages = [...bundle.messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const entries: DiaryEntry[] = [];
  const knownPeople = new Map(
    bundle.npcs.filter((n) => n.statblock?.discovered !== false).map((n) => [n.name.toLowerCase(), n] as const)
  );
  const seenPlaces = new Set<string>();
  const seenPeople = new Set<string>();
  const seenQuests = new Set<string>();

  const opening = messages.find((m) => m.role === "assistant");
  if (opening) {
    const place = opening.content.match(/^\*\*(.+?)\*\*/)?.[1];
    if (place) seenPlaces.add(place.toLowerCase());
    entries.push({
      at: opening.createdAt,
      kind: "start",
      title: place ? `Comienza la aventura en ${place}` : "Comienza la aventura",
    });
    const personal = bundle.quests.find((q) => q.personal);
    if (personal) {
      seenQuests.add(personal.title.toLowerCase());
      entries.push({
        at: opening.createdAt,
        kind: "quest",
        title: `Tu propósito: ${personal.title}`,
        text: personal.objectives[0]?.text,
      });
    }
  }

  let fight: { names: string[] } | null = null;

  for (const m of messages) {
    if (m.role === "user") continue;
    const lines = messageLines(m);

    if (lines.some((l) => l.includes("¡Combate iniciado!"))) fight = { names: [] };
    for (const line of lines) {
      const target = killTarget(line);
      if (target) (fight ||= { names: [] }).names.push(target);
    }
    if (lines.some((l) => l.includes("🏆")) && fight) {
      entries.push({
        at: m.createdAt,
        kind: "victory",
        title: "Victoria",
        text: fight.names.length ? `Caen: ${foeList(fight.names)}.` : undefined,
      });
      fight = null;
    }
    if (lines.some((l) => /inconsciente \(0 PG\)/i.test(l))) {
      entries.push({ at: m.createdAt, kind: "downed", title: "Caes inconsciente" });
    }

    const level = m.content.match(/alcanza el Nivel (\d+)/);
    if (level) entries.push({ at: m.createdAt, kind: "level", title: `Alcanzas el nivel ${level[1]}` });

    for (const s of m.metadata?.stateChanges || []) {
      const place = s.match(/^Lugar: (.+)$/)?.[1]?.trim();
      if (place && !seenPlaces.has(place.toLowerCase())) {
        seenPlaces.add(place.toLowerCase());
        entries.push({ at: m.createdAt, kind: "place", title: `Llegas a ${place}` });
      }
      const person = s.match(/^PNJ: (.+)$/)?.[1]?.trim();
      const record = person ? knownPeople.get(person.toLowerCase()) : undefined;
      if (record && !seenPeople.has(record.id)) {
        seenPeople.add(record.id);
        entries.push({
          at: m.createdAt,
          kind: "person",
          title: `Conoces a ${record.name}`,
          text: record.title || undefined,
        });
      }
      const quest = s.match(/^Misi[oó]n(?: personal)?: (.+)$/)?.[1]?.trim();
      if (quest && !seenQuests.has(quest.toLowerCase())) {
        seenQuests.add(quest.toLowerCase());
        entries.push({ at: m.createdAt, kind: "quest", title: `Nueva misión: ${quest.replace(/^\[[^\]]*\]\s*/, "")}` });
      }
      const step = s.match(/^Paso cumplido en «(.+)»/)?.[1];
      if (step) entries.push({ at: m.createdAt, kind: "step", title: `Avanzas en «${step}»` });
    }
  }

  for (const c of bundle.chapters) {
    entries.push({ at: c.createdAt, kind: "chapter", title: `Capítulo ${c.chapterNumber}: ${c.title}`, text: c.summary });
  }
  for (const q of bundle.quests) {
    if (q.status === "completed" || q.status === "failed") {
      entries.push({
        at: q.updatedAt,
        kind: "quest",
        title: `${q.status === "completed" ? "Misión cumplida" : "Misión fallida"}: ${q.title.replace(/^\[[^\]]*\]\s*/, "")}`,
      });
    }
  }

  entries.sort((a, b) => a.at.localeCompare(b.at));

  const starts = sessionsOf(messages).starts;
  const sessions: DiarySession[] = [];
  for (const e of entries) {
    const t = Date.parse(e.at);
    let idx = 0;
    for (let i = 0; i < starts.length; i++) if (t >= starts[i]) idx = i;
    let s = sessions.find((x) => x.number === idx + 1);
    if (!s) {
      s = { number: idx + 1, startedAt: starts[idx] ? new Date(starts[idx]).toISOString() : e.at, entries: [] };
      sessions.push(s);
    }
    s.entries.push(e);
  }
  return sessions.sort((a, b) => a.number - b.number);
}
