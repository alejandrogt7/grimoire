import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  AppSettings,
  Campaign,
  CampaignBundle,
  ChapterRecord,
  Character,
  ChatMessage,
  CombatState,
  Companion,
  LocationRecord,
  MessageMetadata,
  NpcMemory,
  NpcRecord,
  NpcStatblock,
  PendingRoll,
  SceneState,
  QuestRecord,
  SettlementRumor,
  ThreatClock,
  BattlemapMemory,
} from "@/types/game";
import { extractMemoryKeywords } from "./memory";
import { extractMapMemory } from "./mapgen";
import { calculateArmorClass } from "./rules";
import { applyObjectiveChanges } from "./personalQuest";

const DATA_DIR = process.env.GRIMOIRE_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "grimoire.db");

declare global {
  // eslint-disable-next-line no-var
  var __grimoireDb: DatabaseSync | undefined;
}

export const EMPTY_COMBAT: CombatState = {
  active: false,
  round: 1,
  turnIndex: 0,
  combatants: [],
};

export function getDefaultSettings(): AppSettings {
  return {
    sameModelForBoth: false,
    referee: {
      provider: process.env.GEMINI_API_KEY ? "gemini" : "local_lmstudio",
      baseUrl: process.env.GEMINI_API_KEY
        ? "https://generativelanguage.googleapis.com"
        : process.env.LMSTUDIO_BASE_URL || "http://localhost:1234/v1",
      model: process.env.GEMINI_API_KEY ? "gemini-2.5-flash" : "local-model",
      temperature: 0.2,
      maxTokens: 1200,
    },
    narrator: {
      provider: "local_lmstudio",
      baseUrl: process.env.LMSTUDIO_BASE_URL || "http://localhost:1234/v1",
      model: "local-model",
      temperature: 0.85,
      maxTokens: 1600,
    },
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    openrouterApiKey: process.env.OPENROUTER_API_KEY || "",
    customApiKey: "",
    geminiSafetyLevel: "BLOCK_NONE",
    narratorStyle: "balanced",
    uiLanguage: "es",
  };
}

function initDb(): DatabaseSync {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      setting TEXT NOT NULL,
      tone TEXT NOT NULL,
      lethality TEXT NOT NULL,
      content_rating TEXT NOT NULL,
      world_summary TEXT NOT NULL,
      current_location TEXT NOT NULL,
      in_world_time TEXT NOT NULL,
      dm_notes TEXT NOT NULL,
      combat_state_json TEXT NOT NULL,
      pending_roll_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL UNIQUE,
      data_json TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS companions (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_campaign ON messages(campaign_id, created_at);

    CREATE TABLE IF NOT EXISTS npcs (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      disposition INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'alive',
      location TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      secrets TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS quests (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      description TEXT NOT NULL DEFAULT '',
      objectives_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS locations (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      name TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT '',
      danger_level TEXT NOT NULL DEFAULT 'low',
      description TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clocks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      title TEXT NOT NULL,
      segments INTEGER NOT NULL DEFAULT 6,
      filled INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chapters (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      chapter_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      in_world_time TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      bundle_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_campaign ON snapshots(campaign_id, created_at);

    CREATE TABLE IF NOT EXISTS battlemap_memory (
      campaign_id TEXT NOT NULL,
      map_key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, map_key),
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );
  `);

  // Optional SQLite FTS5 index for instant long-term chronicle memory search
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        message_id UNINDEXED,
        campaign_id UNINDEXED,
        content
      );
    `);
  } catch {
    // Fallback to in-memory keyword scoring if FTS5 is unavailable
  }

  // Safe, idempotent migrations for Milestone 2 (NPC minds/statblocks + living settlements)
  ensureColumn(db, "npcs", "trust", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "npcs", "affection", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "npcs", "fear", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "npcs", "respect", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "npcs", "agenda", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "npcs", "statblock_json", "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, "npcs", "memories_json", "TEXT NOT NULL DEFAULT '[]'");

  ensureColumn(db, "locations", "population_size", "TEXT NOT NULL DEFAULT 'Asentamiento local'");
  ensureColumn(db, "locations", "order_level", "INTEGER NOT NULL DEFAULT 55");
  ensureColumn(db, "locations", "prosperity", "INTEGER NOT NULL DEFAULT 50");
  ensureColumn(db, "locations", "guard_alert", "INTEGER NOT NULL DEFAULT 15");
  ensureColumn(db, "locations", "reputation", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "locations", "factions_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "locations", "rumors_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "locations", "governor", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "locations", "economy", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "locations", "shop_items_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "locations", "connected_to_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, "locations", "discovered", "INTEGER NOT NULL DEFAULT 1");

  return db;
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export const DEFAULT_NPC_STATBLOCK: NpcStatblock = {
  maxHp: 11,
  currentHp: 11,
  ac: 11,
  attackBonus: 2,
  damageDice: "1d6",
  role: "Plebeyo / Civil",
};

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(String(raw));
    if (parsed && typeof parsed === "object") {
      if (Array.isArray(fallback)) {
        return (Array.isArray(parsed) ? parsed : fallback) as T;
      }
      return { ...fallback, ...parsed } as T;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/** Newer columns, checked once per module load so a dev server that kept its connection open picks them up too. */
let lateColumnsChecked = false;
function ensureLateColumns(db: DatabaseSync): void {
  ensureColumn(db, "quests", "personal", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "quests", "secret", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "campaigns", "scene_json", "TEXT");
}

export function getDb(): DatabaseSync {
  if (!globalThis.__grimoireDb) {
    globalThis.__grimoireDb = initDb();
  }
  if (!lateColumnsChecked) {
    ensureLateColumns(globalThis.__grimoireDb);
    lateColumnsChecked = true;
  }
  return globalThis.__grimoireDb;
}

export function getSettings(): AppSettings {
  const db = getDb();
  const row = db
    .prepare("SELECT data_json FROM settings WHERE id = 'default'")
    .get() as { data_json: string } | undefined;

  const defaults = getDefaultSettings();
  if (!row) return defaults;

  try {
    const parsed = JSON.parse(row.data_json) as Partial<AppSettings>;
    return {
      ...defaults,
      ...parsed,
      referee: { ...defaults.referee, ...(parsed.referee || {}) },
      narrator: { ...defaults.narrator, ...(parsed.narrator || {}) },
      geminiApiKey: parsed.geminiApiKey || process.env.GEMINI_API_KEY || "",
      openrouterApiKey:
        parsed.openrouterApiKey || process.env.OPENROUTER_API_KEY || "",
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): AppSettings {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (id, data_json, updated_at)
     VALUES ('default', ?, ?)
     ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify(settings), now);
  return getSettings();
}

function parseScene(raw: unknown): SceneState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(String(raw)) as SceneState;
    return s && typeof s.place === "string" && Array.isArray(s.present) ? s : null;
  } catch {
    return null;
  }
}

function rowToCampaign(row: Record<string, unknown>): Campaign {
  return {
    id: String(row.id),
    title: String(row.title),
    setting: String(row.setting),
    tone: row.tone as Campaign["tone"],
    lethality: row.lethality as Campaign["lethality"],
    contentRating: row.content_rating as Campaign["contentRating"],
    worldSummary: String(row.world_summary),
    currentLocation: String(row.current_location),
    inWorldTime: String(row.in_world_time),
    dmNotes: String(row.dm_notes),
    combatState: row.combat_state_json
      ? (JSON.parse(String(row.combat_state_json)) as CombatState)
      : EMPTY_COMBAT,
    pendingRoll: row.pending_roll_json
      ? (JSON.parse(String(row.pending_roll_json)) as PendingRoll)
      : null,
    scene: parseScene(row.scene_json),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface CampaignSummary {
  campaign: Campaign;
  characterName: string;
  characterClass: string;
  characterRace: string;
  characterLevel: number;
  characterPortrait?: string;
  messageCount: number;
}

export function listCampaigns(): CampaignSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, ch.data_json AS char_json,
              (SELECT COUNT(*) FROM messages m WHERE m.campaign_id = c.id) AS msg_count
       FROM campaigns c
       LEFT JOIN characters ch ON ch.campaign_id = c.id
       ORDER BY c.updated_at DESC`
    )
    .all() as Record<string, unknown>[];

  return rows.map((r) => {
    const campaign = rowToCampaign(r);
    let characterName = "Sin personaje";
    let characterClass = "";
    let characterRace = "";
    let characterLevel = 1;
    let characterPortrait: string | undefined;
    if (r.char_json) {
      try {
        const ch = JSON.parse(String(r.char_json)) as Character;
        characterName = ch.name;
        characterClass = ch.className;
        characterRace = ch.race;
        characterLevel = ch.level;
        characterPortrait = ch.tokenImageUrl || undefined;
      } catch {
        // ignore malformed json
      }
    }
    return {
      campaign,
      characterName,
      characterClass,
      characterRace,
      characterLevel,
      characterPortrait,
      messageCount: Number(r.msg_count || 0),
    };
  });
}

export function createCampaignWithCharacter(params: {
  campaign: Omit<Campaign, "createdAt" | "updatedAt" | "combatState" | "pendingRoll">;
  character: Character;
  openingMessage: string;
  initialLocationDescription?: string;
}): CampaignBundle {
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO campaigns (
      id, title, setting, tone, lethality, content_rating, world_summary,
      current_location, in_world_time, dm_notes, combat_state_json,
      pending_roll_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.campaign.id,
    params.campaign.title,
    params.campaign.setting,
    params.campaign.tone,
    params.campaign.lethality,
    params.campaign.contentRating,
    params.campaign.worldSummary,
    params.campaign.currentLocation,
    params.campaign.inWorldTime,
    params.campaign.dmNotes,
    JSON.stringify(EMPTY_COMBAT),
    null,
    now,
    now
  );

  db.prepare(
    `INSERT INTO characters (id, campaign_id, data_json) VALUES (?, ?, ?)`
  ).run(params.character.id, params.campaign.id, JSON.stringify(params.character));

  db.prepare(
    `INSERT INTO locations (id, campaign_id, name, region, danger_level, description, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.campaign.id,
    params.campaign.currentLocation,
    params.campaign.setting,
    "low",
    params.initialLocationDescription || params.campaign.worldSummary,
    now
  );

  db.prepare(
    `INSERT INTO messages (id, campaign_id, role, content, metadata_json, created_at)
     VALUES (?, ?, 'assistant', ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.campaign.id,
    params.openingMessage,
    JSON.stringify({}),
    now
  );

  const bundle = getCampaignBundle(params.campaign.id);
  if (!bundle) throw new Error("No se pudo cargar la campaña recién creada.");
  return bundle;
}

export function getCampaignBundle(campaignId: string): CampaignBundle | null {
  const db = getDb();
  const cRow = db
    .prepare("SELECT * FROM campaigns WHERE id = ?")
    .get(campaignId) as Record<string, unknown> | undefined;
  if (!cRow) return null;

  const chRow = db
    .prepare("SELECT data_json FROM characters WHERE campaign_id = ?")
    .get(campaignId) as { data_json: string } | undefined;
  if (!chRow) return null;

  const companionRows = db
    .prepare("SELECT data_json FROM companions WHERE campaign_id = ?")
    .all(campaignId) as { data_json: string }[];

  const msgRows = db
    .prepare(
      "SELECT * FROM messages WHERE campaign_id = ? ORDER BY rowid ASC"
    )
    .all(campaignId) as Record<string, unknown>[];

  const npcRows = db
    .prepare("SELECT * FROM npcs WHERE campaign_id = ? ORDER BY updated_at DESC")
    .all(campaignId) as Record<string, unknown>[];

  const questRows = db
    .prepare("SELECT * FROM quests WHERE campaign_id = ? ORDER BY updated_at DESC")
    .all(campaignId) as Record<string, unknown>[];

  const locRows = db
    .prepare("SELECT * FROM locations WHERE campaign_id = ? ORDER BY updated_at DESC")
    .all(campaignId) as Record<string, unknown>[];

  const clockRows = db
    .prepare("SELECT * FROM clocks WHERE campaign_id = ?")
    .all(campaignId) as Record<string, unknown>[];

  const chapterRows = db
    .prepare(
      "SELECT * FROM chapters WHERE campaign_id = ? ORDER BY chapter_number ASC"
    )
    .all(campaignId) as Record<string, unknown>[];

  return {
    campaign: rowToCampaign(cRow),
    character: withDerivedAc(JSON.parse(chRow.data_json) as Character),
    companions: companionRows.map((r) => JSON.parse(r.data_json) as Companion),
    messages: msgRows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      role: r.role as ChatMessage["role"],
      content: String(r.content),
      metadata: r.metadata_json
        ? (JSON.parse(String(r.metadata_json)) as MessageMetadata)
        : undefined,
      createdAt: String(r.created_at),
    })),
    npcs: npcRows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      name: String(r.name),
      title: String(r.title),
      disposition: Number(r.disposition),
      trust: Number(r.trust ?? 0),
      affection: Number(r.affection ?? 0),
      fear: Number(r.fear ?? 0),
      respect: Number(r.respect ?? 0),
      status: r.status as NpcRecord["status"],
      location: String(r.location),
      description: String(r.description),
      agenda: String(r.agenda ?? ""),
      secrets: String(r.secrets),
      statblock: parseJsonSafe<NpcStatblock>(r.statblock_json, DEFAULT_NPC_STATBLOCK),
      memories: parseJsonSafe<NpcMemory[]>(r.memories_json, []),
      updatedAt: String(r.updated_at),
    })),
    quests: questRows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      title: String(r.title),
      status: r.status as QuestRecord["status"],
      description: String(r.description),
      objectives: JSON.parse(String(r.objectives_json || "[]")),
      personal: Number(r.personal || 0) === 1,
      secret: String(r.secret || ""),
      updatedAt: String(r.updated_at),
    })),
    locations: locRows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      name: String(r.name),
      region: String(r.region),
      dangerLevel: r.danger_level as LocationRecord["dangerLevel"],
      description: String(r.description),
      populationSize: String(r.population_size ?? "Asentamiento local"),
      governor: String(r.governor ?? "") || undefined,
      economy: String(r.economy ?? "") || undefined,
      shopItems: parseJsonSafe<LocationRecord["shopItems"]>(r.shop_items_json, []),
      connectedTo: parseJsonSafe<string[]>(r.connected_to_json, []),
      discovered: r.discovered === undefined || r.discovered === null ? true : Boolean(r.discovered),
      orderLevel: Number(r.order_level ?? 55),
      prosperity: Number(r.prosperity ?? 50),
      guardAlert: Number(r.guard_alert ?? 15),
      reputation: Number(r.reputation ?? 0),
      factions: parseJsonSafe<string[]>(r.factions_json, []),
      rumors: parseJsonSafe<SettlementRumor[]>(r.rumors_json, []),
      updatedAt: String(r.updated_at),
    })),
    clocks: clockRows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      title: String(r.title),
      segments: Number(r.segments),
      filled: Number(r.filled),
      hidden: Boolean(r.hidden),
      description: String(r.description),
    })),
    chapters: chapterRows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      chapterNumber: Number(r.chapter_number),
      title: String(r.title),
      summary: String(r.summary),
      inWorldTime: String(r.in_world_time || ""),
      createdAt: String(r.created_at),
    })),
  };
}

export function deleteCampaign(campaignId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM campaigns WHERE id = ?").run(campaignId);
}

/** What a place remembers from earlier fights (destroyed props, scorch marks, blood). */
export function getBattlemapMemory(campaignId: string, mapKey: string): BattlemapMemory | null {
  const row = getDb()
    .prepare("SELECT data_json FROM battlemap_memory WHERE campaign_id = ? AND map_key = ?")
    .get(campaignId, mapKey) as { data_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.data_json) as BattlemapMemory;
  } catch {
    return null;
  }
}

function rememberBattlemap(campaignId: string, combat: CombatState): void {
  const map = combat.battlemap;
  if (!combat.active || !map?.mapKey) return;
  const memory = extractMapMemory(map, getBattlemapMemory(campaignId, map.mapKey));
  getDb()
    .prepare(
      `INSERT INTO battlemap_memory (campaign_id, map_key, data_json, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(campaign_id, map_key) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
    )
    .run(campaignId, map.mapKey, JSON.stringify(memory), new Date().toISOString());
}

export function updateCampaign(
  campaignId: string,
  patch: Partial<{
    title: string;
    tone: Campaign["tone"];
    lethality: Campaign["lethality"];
    contentRating: Campaign["contentRating"];
    worldSummary: string;
    currentLocation: string;
    inWorldTime: string;
    dmNotes: string;
    combatState: CombatState;
    pendingRoll: PendingRoll | null;
    scene: SceneState | null;
  }>
): void {
  const db = getDb();
  const current = db
    .prepare("SELECT * FROM campaigns WHERE id = ?")
    .get(campaignId) as Record<string, unknown> | undefined;
  if (!current) return;

  if (patch.combatState) rememberBattlemap(campaignId, patch.combatState);

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE campaigns SET
      title = ?,
      tone = ?,
      lethality = ?,
      content_rating = ?,
      world_summary = ?,
      current_location = ?,
      in_world_time = ?,
      dm_notes = ?,
      combat_state_json = ?,
      pending_roll_json = ?,
      scene_json = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    patch.title ?? String(current.title),
    patch.tone ?? String(current.tone),
    patch.lethality ?? String(current.lethality),
    patch.contentRating ?? String(current.content_rating),
    patch.worldSummary ?? String(current.world_summary),
    patch.currentLocation ?? String(current.current_location),
    patch.inWorldTime ?? String(current.in_world_time),
    patch.dmNotes ?? String(current.dm_notes),
    patch.combatState !== undefined
      ? JSON.stringify(patch.combatState)
      : String(current.combat_state_json),
    patch.pendingRoll !== undefined
      ? patch.pendingRoll
        ? JSON.stringify(patch.pendingRoll)
        : null
      : (current.pending_roll_json as string | null),
    patch.scene !== undefined
      ? patch.scene
        ? JSON.stringify(patch.scene)
        : null
      : ((current.scene_json as string | null) ?? null),
    now,
    campaignId
  );
}

/** AC is derived from armour and active effects; sheets saved before an effect existed catch up here. */
function withDerivedAc(character: Character): Character {
  try {
    character.ac = calculateArmorClass(character);
  } catch {
    // Malformed legacy sheet: keep the stored AC
  }
  return character;
}

export function saveCharacter(character: Character): void {
  const db = getDb();
  db.prepare("UPDATE characters SET data_json = ? WHERE campaign_id = ?").run(
    JSON.stringify(character),
    character.campaignId
  );
  db.prepare("UPDATE campaigns SET updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    character.campaignId
  );
}

export function addMessage(
  campaignId: string,
  role: ChatMessage["role"],
  content: string,
  metadata?: MessageMetadata
): ChatMessage {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO messages (id, campaign_id, role, content, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, campaignId, role, content, metadata ? JSON.stringify(metadata) : null, now);
  try {
    db.prepare(
      `INSERT INTO messages_fts (message_id, campaign_id, content) VALUES (?, ?, ?)`
    ).run(id, campaignId, content);
  } catch {
    // ignore if FTS5 disabled
  }
  db.prepare("UPDATE campaigns SET updated_at = ? WHERE id = ?").run(now, campaignId);
  return { id, campaignId, role, content, metadata, createdAt: now };
}

export function addChapter(
  campaignId: string,
  chapter: { chapterNumber: number; title: string; summary: string; inWorldTime: string }
): ChapterRecord {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chapters (id, campaign_id, chapter_number, title, summary, in_world_time, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    campaignId,
    chapter.chapterNumber,
    chapter.title,
    chapter.summary,
    chapter.inWorldTime,
    now
  );
  return {
    id,
    campaignId,
    chapterNumber: chapter.chapterNumber,
    title: chapter.title,
    summary: chapter.summary,
    inWorldTime: chapter.inWorldTime,
    createdAt: now,
  };
}

export function updateChapter(
  chapterId: string,
  patch: { title?: string; summary?: string }
): void {
  const db = getDb();
  if (patch.title !== undefined) {
    db.prepare("UPDATE chapters SET title = ? WHERE id = ?").run(patch.title, chapterId);
  }
  if (patch.summary !== undefined) {
    db.prepare("UPDATE chapters SET summary = ? WHERE id = ?").run(patch.summary, chapterId);
  }
}

export function searchCampaignMemoryFTS(
  campaignId: string,
  queryText: string,
  excludeIds: Set<string>,
  limit = 4
): string[] {
  const keywords = extractMemoryKeywords(queryText);
  if (keywords.length === 0) return [];
  const db = getDb();
  const ftsQuery = keywords.map((k) => `"${k.replace(/"/g, "")}"`).join(" OR ");
  try {
    const rows = db
      .prepare(
        `SELECT message_id, content
         FROM messages_fts
         WHERE campaign_id = ? AND messages_fts MATCH ?
         ORDER BY bm25(messages_fts)
         LIMIT ?`
      )
      .all(campaignId, ftsQuery, limit + excludeIds.size) as Array<{
      message_id: string;
      content: string;
    }>;

    return rows
      .filter((r) => !excludeIds.has(r.message_id))
      .slice(0, limit)
      .map((r) =>
        r.content.length > 260 ? `${r.content.slice(0, 260).trim()}…` : r.content.trim()
      );
  } catch {
    return [];
  }
}

export function saveCampaignSnapshot(campaignId: string, label = "Turno"): void {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) return;
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  // Messages are append-only, so instead of copying the whole chronicle into every snapshot (25 copies
  // of an ever-growing history) we store only the rowid of the last message and trim back to it on undo.
  const maxRow = db
    .prepare("SELECT MAX(rowid) AS maxRowid FROM messages WHERE campaign_id = ?")
    .get(campaignId) as { maxRowid: number | null } | undefined;
  const lightBundle: CampaignBundle & { messagesMaxRowid?: number } = {
    ...bundle,
    messages: [],
    messagesMaxRowid: Number(maxRow?.maxRowid ?? 0),
  };
  db.prepare(
    `INSERT INTO snapshots (id, campaign_id, label, bundle_json, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, campaignId, label, JSON.stringify(lightBundle), now);

  // Keep only the latest 25 snapshots per campaign
  db.prepare(
    `DELETE FROM snapshots
     WHERE campaign_id = ?
       AND rowid NOT IN (
         SELECT rowid FROM snapshots WHERE campaign_id = ? ORDER BY rowid DESC LIMIT 25
       )`
  ).run(campaignId, campaignId);
}

export function restoreLatestSnapshot(campaignId: string): {
  restored: boolean;
  label?: string;
} {
  const db = getDb();
  const snap = db
    .prepare(
      `SELECT id, label, bundle_json FROM snapshots
       WHERE campaign_id = ?
       ORDER BY rowid DESC LIMIT 1`
    )
    .get(campaignId) as { id: string; label: string; bundle_json: string } | undefined;

  if (!snap) return { restored: false };

  const b = JSON.parse(snap.bundle_json) as CampaignBundle & { messagesMaxRowid?: number };
  const now = new Date().toISOString();
  const isLightSnapshot = typeof b.messagesMaxRowid === "number";

  db.exec("BEGIN;");
  try {
    // 1. Restore campaign row
    db.prepare(
      `UPDATE campaigns SET
        title = ?, setting = ?, tone = ?, lethality = ?, content_rating = ?,
        world_summary = ?, current_location = ?, in_world_time = ?, dm_notes = ?,
        combat_state_json = ?, pending_roll_json = ?, scene_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      b.campaign.title,
      b.campaign.setting,
      b.campaign.tone,
      b.campaign.lethality,
      b.campaign.contentRating,
      b.campaign.worldSummary,
      b.campaign.currentLocation,
      b.campaign.inWorldTime,
      b.campaign.dmNotes,
      JSON.stringify(b.campaign.combatState || EMPTY_COMBAT),
      b.campaign.pendingRoll ? JSON.stringify(b.campaign.pendingRoll) : null,
      b.campaign.scene ? JSON.stringify(b.campaign.scene) : null,
      now,
      campaignId
    );

    // 2. Restore character
    db.prepare("UPDATE characters SET data_json = ? WHERE campaign_id = ?").run(
      JSON.stringify(b.character),
      campaignId
    );

    // 3. Wipe and restore all child collections cleanly
    db.prepare("DELETE FROM companions WHERE campaign_id = ?").run(campaignId);
    for (const comp of b.companions || []) {
      db.prepare("INSERT INTO companions (id, campaign_id, data_json) VALUES (?, ?, ?)").run(
        comp.id,
        campaignId,
        JSON.stringify(comp)
      );
    }

    if (isLightSnapshot) {
      // Light snapshot: drop only the messages written after it was taken.
      const newer = db
        .prepare("SELECT id FROM messages WHERE campaign_id = ? AND rowid > ?")
        .all(campaignId, b.messagesMaxRowid!) as Array<{ id: string }>;
      for (const row of newer) {
        try {
          db.prepare("DELETE FROM messages_fts WHERE message_id = ?").run(row.id);
        } catch {
          // FTS5 optional
        }
      }
      db.prepare("DELETE FROM messages WHERE campaign_id = ? AND rowid > ?").run(
        campaignId,
        b.messagesMaxRowid!
      );
    } else {
      db.prepare("DELETE FROM messages WHERE campaign_id = ?").run(campaignId);
      try {
        db.prepare("DELETE FROM messages_fts WHERE campaign_id = ?").run(campaignId);
      } catch {
        // FTS5 optional
      }
    }
    for (const msg of isLightSnapshot ? [] : b.messages || []) {
      db.prepare(
        `INSERT INTO messages (id, campaign_id, role, content, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        msg.id,
        campaignId,
        msg.role,
        msg.content,
        msg.metadata ? JSON.stringify(msg.metadata) : null,
        msg.createdAt
      );
      try {
        db.prepare(
          `INSERT INTO messages_fts (message_id, campaign_id, content) VALUES (?, ?, ?)`
        ).run(msg.id, campaignId, msg.content);
      } catch {
        // ignore
      }
    }

    db.prepare("DELETE FROM npcs WHERE campaign_id = ?").run(campaignId);
    for (const npc of b.npcs || []) {
      db.prepare(
        `INSERT INTO npcs (
          id, campaign_id, name, title, disposition, trust, fear, respect,
          status, location, description, agenda, secrets, statblock_json, memories_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        npc.id,
        campaignId,
        npc.name,
        npc.title,
        npc.disposition,
        npc.trust ?? 0,
        npc.fear ?? 0,
        npc.respect ?? 0,
        npc.status,
        npc.location,
        npc.description,
        npc.agenda ?? "",
        npc.secrets,
        JSON.stringify(npc.statblock || DEFAULT_NPC_STATBLOCK),
        JSON.stringify(npc.memories || []),
        npc.updatedAt
      );
    }

    db.prepare("DELETE FROM quests WHERE campaign_id = ?").run(campaignId);
    for (const q of b.quests || []) {
      db.prepare(
        `INSERT INTO quests (id, campaign_id, title, status, description, objectives_json, personal, secret, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        q.id,
        campaignId,
        q.title,
        q.status,
        q.description,
        JSON.stringify(q.objectives || []),
        q.personal ? 1 : 0,
        q.secret || "",
        q.updatedAt
      );
    }

    db.prepare("DELETE FROM locations WHERE campaign_id = ?").run(campaignId);
    for (const loc of b.locations || []) {
      db.prepare(
        `INSERT INTO locations (
          id, campaign_id, name, region, danger_level, description,
          population_size, order_level, prosperity, guard_alert, reputation,
          factions_json, rumors_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        loc.id,
        campaignId,
        loc.name,
        loc.region,
        loc.dangerLevel,
        loc.description,
        loc.populationSize || "Asentamiento local",
        loc.orderLevel ?? 55,
        loc.prosperity ?? 50,
        loc.guardAlert ?? 15,
        loc.reputation ?? 0,
        JSON.stringify(loc.factions || []),
        JSON.stringify(loc.rumors || []),
        loc.updatedAt
      );
    }

    db.prepare("DELETE FROM clocks WHERE campaign_id = ?").run(campaignId);
    for (const cl of b.clocks || []) {
      db.prepare(
        `INSERT INTO clocks (id, campaign_id, title, segments, filled, hidden, description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(cl.id, campaignId, cl.title, cl.segments, cl.filled, cl.hidden ? 1 : 0, cl.description);
    }

    db.prepare("DELETE FROM chapters WHERE campaign_id = ?").run(campaignId);
    for (const ch of b.chapters || []) {
      db.prepare(
        `INSERT INTO chapters (id, campaign_id, chapter_number, title, summary, in_world_time, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(ch.id, campaignId, ch.chapterNumber, ch.title, ch.summary, ch.inWorldTime, ch.createdAt);
    }

    // Consume this snapshot so a second Undo goes one step further back!
    db.prepare("DELETE FROM snapshots WHERE id = ?").run(snap.id);
    db.exec("COMMIT;");
    return { restored: true, label: snap.label };
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }
}

export function deleteLastTurn(campaignId: string): { restoredFromSnapshot: boolean } {
  const snapResult = restoreLatestSnapshot(campaignId);
  if (snapResult.restored) {
    return { restoredFromSnapshot: true };
  }

  // Legacy fallback (for old turns created before snapshot system): delete trailing turn AND safely clear stuck combat/roll
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, role FROM messages WHERE campaign_id = ? ORDER BY rowid DESC LIMIT 4"
    )
    .all(campaignId) as { id: string; role: string }[];

  if (rows.length <= 1) return { restoredFromSnapshot: false };

  let deletedUser = false;
  for (const row of rows) {
    if (deletedUser) break;
    db.prepare("DELETE FROM messages WHERE id = ?").run(row.id);
    if (row.role === "user") {
      deletedUser = true;
    }
  }
  updateCampaign(campaignId, { pendingRoll: null, combatState: EMPTY_COMBAT });
  return { restoredFromSnapshot: false };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function upsertNpc(
  campaignId: string,
  npc: {
    name: string;
    title?: string;
    dispositionDelta?: number;
    disposition?: number;
    trustDelta?: number;
    affectionDelta?: number;
    fearDelta?: number;
    respectDelta?: number;
    status?: NpcRecord["status"];
    location?: string;
    description?: string;
    agenda?: string;
    secrets?: string;
    statblock?: Partial<NpcStatblock>;
    addMemory?: { summary: string; impact?: NpcMemory["impact"]; date?: string };
  }
): NpcRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare(
      "SELECT * FROM npcs WHERE campaign_id = ? AND lower(name) = lower(?)"
    )
    .get(campaignId, npc.name) as Record<string, unknown> | undefined;

  if (existing) {
    const prevDisp = Number(existing.disposition ?? 0);
    const prevTrust = Number(existing.trust ?? 0);
    const prevFear = Number(existing.fear ?? 0);
    const prevRespect = Number(existing.respect ?? 0);

    const nextTrust = clamp(prevTrust + (npc.trustDelta ?? npc.dispositionDelta ?? 0), -100, 100);
    const nextAffection = clamp(Number(existing.affection ?? 0) + (npc.affectionDelta ?? 0), 0, 100);
    const nextFear = clamp(prevFear + (npc.fearDelta ?? 0), 0, 100);
    const nextRespect = clamp(prevRespect + (npc.respectDelta ?? 0), -100, 100);
    const nextDisp = clamp(
      typeof npc.disposition === "number"
        ? npc.disposition
        : prevDisp + (npc.dispositionDelta ?? npc.trustDelta ?? 0),
      -100,
      100
    );

    const prevStat = parseJsonSafe<NpcStatblock>(existing.statblock_json, DEFAULT_NPC_STATBLOCK);
    const nextStat: NpcStatblock = npc.statblock
      ? {
          ...prevStat,
          ...npc.statblock,
          currentHp: npc.statblock.currentHp ?? npc.statblock.maxHp ?? prevStat.currentHp,
        }
      : prevStat;

    const prevMems = parseJsonSafe<NpcMemory[]>(existing.memories_json, []);
    const nextMems = [...prevMems];
    if (npc.addMemory?.summary?.trim()) {
      nextMems.push({
        date: npc.addMemory.date || now.slice(0, 10),
        summary: npc.addMemory.summary.trim(),
        impact: npc.addMemory.impact || "neutral",
      });
    }
    const trimmedMems = nextMems.slice(-12);

    db.prepare(
      `UPDATE npcs SET
        title = ?, disposition = ?, trust = ?, affection = ?, fear = ?, respect = ?,
        status = ?, location = ?, description = ?, agenda = ?, secrets = ?,
        statblock_json = ?, memories_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      npc.title || String(existing.title),
      nextDisp,
      nextTrust,
      nextAffection,
      nextFear,
      nextRespect,
      npc.status || String(existing.status),
      npc.location || String(existing.location),
      npc.description || String(existing.description),
      npc.agenda || String(existing.agenda ?? ""),
      npc.secrets || String(existing.secrets),
      JSON.stringify(nextStat),
      JSON.stringify(trimmedMems),
      now,
      String(existing.id)
    );
    return {
      id: String(existing.id),
      campaignId,
      name: String(existing.name),
      title: npc.title || String(existing.title),
      disposition: nextDisp,
      trust: nextTrust,
      affection: nextAffection,
      fear: nextFear,
      respect: nextRespect,
      status: (npc.status || String(existing.status)) as NpcRecord["status"],
      location: npc.location || String(existing.location),
      description: npc.description || String(existing.description),
      agenda: npc.agenda || String(existing.agenda ?? ""),
      secrets: npc.secrets || String(existing.secrets),
      statblock: nextStat,
      memories: trimmedMems,
      updatedAt: now,
    };
  }

  const id = crypto.randomUUID();
  const disp = clamp(npc.disposition ?? npc.dispositionDelta ?? npc.trustDelta ?? 0, -100, 100);
  const trust = clamp(npc.trustDelta ?? npc.dispositionDelta ?? 0, -100, 100);
  const affection = clamp(npc.affectionDelta ?? 0, 0, 100);
  const fear = clamp(npc.fearDelta ?? 0, 0, 100);
  const respect = clamp(npc.respectDelta ?? 0, -100, 100);
  const statblock: NpcStatblock = {
    ...DEFAULT_NPC_STATBLOCK,
    ...(npc.statblock || {}),
    currentHp: npc.statblock?.currentHp ?? npc.statblock?.maxHp ?? DEFAULT_NPC_STATBLOCK.maxHp,
  };
  const memories: NpcMemory[] = npc.addMemory?.summary?.trim()
    ? [
        {
          date: npc.addMemory.date || now.slice(0, 10),
          summary: npc.addMemory.summary.trim(),
          impact: npc.addMemory.impact || "neutral",
        },
      ]
    : [];

  db.prepare(
    `INSERT INTO npcs (
      id, campaign_id, name, title, disposition, trust, affection, fear, respect,
      status, location, description, agenda, secrets, statblock_json, memories_json, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    campaignId,
    npc.name,
    npc.title || "Desconocido",
    disp,
    trust,
    affection,
    fear,
    respect,
    npc.status || "alive",
    npc.location || "",
    npc.description || "",
    npc.agenda || "",
    npc.secrets || "",
    JSON.stringify(statblock),
    JSON.stringify(memories),
    now
  );
  return {
    id,
    campaignId,
    name: npc.name,
    title: npc.title || "Desconocido",
    disposition: disp,
    trust,
    fear,
    respect,
    status: npc.status || "alive",
    location: npc.location || "",
    description: npc.description || "",
    agenda: npc.agenda || "",
    secrets: npc.secrets || "",
    statblock,
    memories,
    updatedAt: now,
  };
}

export function upsertQuest(
  campaignId: string,
  quest: {
    title: string;
    status?: QuestRecord["status"];
    description?: string;
    objectives?: { text: string; done: boolean }[];
    /** Appends a step the hero has just uncovered (ignored if already listed). */
    addObjective?: string;
    /** Marks a listed step done (matched loosely by text). */
    completeObjective?: string;
    personal?: boolean;
    secret?: string;
  }
): QuestRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare(
      "SELECT * FROM quests WHERE campaign_id = ? AND lower(title) = lower(?)"
    )
    .get(campaignId, quest.title) as Record<string, unknown> | undefined;

  if (existing) {
    const nextStatus = quest.status || (String(existing.status) as QuestRecord["status"]);
    const nextDesc = quest.description || String(existing.description);
    const nextObj = applyObjectiveChanges(
      quest.objectives ?? JSON.parse(String(existing.objectives_json || "[]")),
      quest.addObjective,
      quest.completeObjective
    );
    const nextPersonal = quest.personal ?? Number(existing.personal || 0) === 1;
    const nextSecret = quest.secret ?? String(existing.secret || "");
    db.prepare(
      `UPDATE quests SET status = ?, description = ?, objectives_json = ?, personal = ?, secret = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextStatus, nextDesc, JSON.stringify(nextObj), nextPersonal ? 1 : 0, nextSecret, now, String(existing.id));
    return {
      id: String(existing.id),
      campaignId,
      title: String(existing.title),
      status: nextStatus,
      description: nextDesc,
      objectives: nextObj,
      personal: nextPersonal,
      secret: nextSecret,
      updatedAt: now,
    };
  }

  const id = crypto.randomUUID();
  const objectives = applyObjectiveChanges(quest.objectives ?? [], quest.addObjective, quest.completeObjective);
  db.prepare(
    `INSERT INTO quests (id, campaign_id, title, status, description, objectives_json, personal, secret, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    campaignId,
    quest.title,
    quest.status || "active",
    quest.description || "",
    JSON.stringify(objectives),
    quest.personal ? 1 : 0,
    quest.secret || "",
    now
  );
  return {
    id,
    campaignId,
    title: quest.title,
    status: quest.status || "active",
    description: quest.description || "",
    objectives,
    personal: Boolean(quest.personal),
    secret: quest.secret || "",
    updatedAt: now,
  };
}

export function upsertLocation(
  campaignId: string,
  loc: {
    name: string;
    region?: string;
    dangerLevel?: LocationRecord["dangerLevel"];
    description?: string;
    populationSize?: string;
    governor?: string;
    economy?: string;
    shopItems?: LocationRecord["shopItems"];
    connectedTo?: string[];
    discovered?: boolean;
    orderDelta?: number;
    prosperityDelta?: number;
    guardAlertDelta?: number;
    reputationDelta?: number;
    addFactions?: string[];
    addRumor?: { text: string; heat?: 1 | 2 | 3 };
  }
): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare(
      "SELECT * FROM locations WHERE campaign_id = ? AND lower(name) = lower(?)"
    )
    .get(campaignId, loc.name) as Record<string, unknown> | undefined;

  if (existing) {
    const nextOrder = clamp(Number(existing.order_level ?? 55) + (loc.orderDelta ?? 0), 0, 100);
    const nextProsp = clamp(Number(existing.prosperity ?? 50) + (loc.prosperityDelta ?? 0), 0, 100);
    const nextAlert = clamp(Number(existing.guard_alert ?? 15) + (loc.guardAlertDelta ?? 0), 0, 100);
    const nextRep = clamp(Number(existing.reputation ?? 0) + (loc.reputationDelta ?? 0), -100, 100);

    const prevFactions = parseJsonSafe<string[]>(existing.factions_json, []);
    const factionSet = new Set([...prevFactions, ...(loc.addFactions || [])]);

    const prevRumors = parseJsonSafe<SettlementRumor[]>(existing.rumors_json, []);
    const nextRumors = [...prevRumors];
    if (loc.addRumor?.text?.trim()) {
      nextRumors.push({
        text: loc.addRumor.text.trim(),
        heat: loc.addRumor.heat || 1,
        createdAt: now,
      });
    }

    const nextGovernor = loc.governor ?? String(existing.governor ?? "");
    const nextEconomy = loc.economy ?? String(existing.economy ?? "");
    const prevShop = parseJsonSafe<LocationRecord["shopItems"]>(existing.shop_items_json, []);
    const nextShop = loc.shopItems && loc.shopItems.length > 0 ? loc.shopItems : prevShop;
    const prevConn = parseJsonSafe<string[]>(existing.connected_to_json, []);
    const nextConn = loc.connectedTo?.length
      ? Array.from(new Set([...prevConn, ...loc.connectedTo]))
      : prevConn;
    const nextDiscovered =
      typeof loc.discovered === "boolean"
        ? loc.discovered || Boolean(existing.discovered)
        : Boolean(existing.discovered ?? 1);

    db.prepare(
      `UPDATE locations SET
        region = ?, danger_level = ?, description = ?, population_size = ?,
        governor = ?, economy = ?, shop_items_json = ?, connected_to_json = ?, discovered = ?,
        order_level = ?, prosperity = ?, guard_alert = ?, reputation = ?,
        factions_json = ?, rumors_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      loc.region || String(existing.region),
      loc.dangerLevel || String(existing.danger_level),
      loc.description || String(existing.description),
      loc.populationSize || String(existing.population_size ?? "Asentamiento local"),
      nextGovernor,
      nextEconomy,
      JSON.stringify(nextShop || []),
      JSON.stringify(nextConn),
      nextDiscovered ? 1 : 0,
      nextOrder,
      nextProsp,
      nextAlert,
      nextRep,
      JSON.stringify(Array.from(factionSet)),
      JSON.stringify(nextRumors.slice(-10)),
      now,
      String(existing.id)
    );
    return;
  }

  const rumors: SettlementRumor[] = loc.addRumor?.text?.trim()
    ? [{ text: loc.addRumor.text.trim(), heat: loc.addRumor.heat || 1, createdAt: now }]
    : [];

  db.prepare(
    `INSERT INTO locations (
      id, campaign_id, name, region, danger_level, description,
      population_size, governor, economy, shop_items_json, connected_to_json, discovered,
      order_level, prosperity, guard_alert, reputation,
      factions_json, rumors_json, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    campaignId,
    loc.name,
    loc.region || "",
    loc.dangerLevel || "medium",
    loc.description || "",
    loc.populationSize || "Asentamiento local",
    loc.governor || "",
    loc.economy || "",
    JSON.stringify(loc.shopItems || []),
    JSON.stringify(loc.connectedTo || []),
    loc.discovered === false ? 0 : 1,
    clamp(55 + (loc.orderDelta ?? 0), 0, 100),
    clamp(50 + (loc.prosperityDelta ?? 0), 0, 100),
    clamp(15 + (loc.guardAlertDelta ?? 0), 0, 100),
    clamp(loc.reputationDelta ?? 0, -100, 100),
    JSON.stringify(loc.addFactions || []),
    JSON.stringify(rumors),
    now
  );
}

export function importCampaignBundle(bundle: CampaignBundle): CampaignBundle {
  const db = getDb();
  const now = new Date().toISOString();
  const newCampaignId = crypto.randomUUID();
  const newCharId = crypto.randomUUID();

  const c = bundle.campaign;
  db.prepare(
    `INSERT INTO campaigns (
      id, title, setting, tone, lethality, content_rating, world_summary,
      current_location, in_world_time, dm_notes, combat_state_json,
      pending_roll_json, scene_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newCampaignId,
    `${c.title} (Importada)`,
    c.setting,
    c.tone,
    c.lethality,
    c.contentRating,
    c.worldSummary,
    c.currentLocation,
    c.inWorldTime,
    c.dmNotes || "",
    JSON.stringify(c.combatState || EMPTY_COMBAT),
    c.pendingRoll ? JSON.stringify(c.pendingRoll) : null,
    c.scene ? JSON.stringify(c.scene) : null,
    now,
    now
  );

  const importedChar: Character = {
    ...bundle.character,
    id: newCharId,
    campaignId: newCampaignId,
  };
  db.prepare("INSERT INTO characters (id, campaign_id, data_json) VALUES (?, ?, ?)").run(
    newCharId,
    newCampaignId,
    JSON.stringify(importedChar)
  );

  for (const comp of bundle.companions || []) {
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO companions (id, campaign_id, data_json) VALUES (?, ?, ?)").run(
      id,
      newCampaignId,
      JSON.stringify({ ...comp, id, campaignId: newCampaignId })
    );
  }

  for (const msg of bundle.messages || []) {
    db.prepare(
      `INSERT INTO messages (id, campaign_id, role, content, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      newCampaignId,
      msg.role,
      msg.content,
      msg.metadata ? JSON.stringify(msg.metadata) : null,
      msg.createdAt || now
    );
  }

  for (const npc of bundle.npcs || []) {
    db.prepare(
      `INSERT INTO npcs (
        id, campaign_id, name, title, disposition, trust, fear, respect,
        status, location, description, agenda, secrets, statblock_json, memories_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      newCampaignId,
      npc.name,
      npc.title || "Desconocido",
      npc.disposition ?? 0,
      npc.trust ?? 0,
      npc.fear ?? 0,
      npc.respect ?? 0,
      npc.status || "alive",
      npc.location || "",
      npc.description || "",
      npc.agenda || "",
      npc.secrets || "",
      JSON.stringify(npc.statblock || DEFAULT_NPC_STATBLOCK),
      JSON.stringify(npc.memories || []),
      npc.updatedAt || now
    );
  }

  for (const q of bundle.quests || []) {
    db.prepare(
      `INSERT INTO quests (id, campaign_id, title, status, description, objectives_json, personal, secret, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      newCampaignId,
      q.title,
      q.status || "active",
      q.description || "",
      JSON.stringify(q.objectives || []),
      q.personal ? 1 : 0,
      q.secret || "",
      q.updatedAt || now
    );
  }

  for (const loc of bundle.locations || []) {
    db.prepare(
      `INSERT INTO locations (
        id, campaign_id, name, region, danger_level, description,
        population_size, order_level, prosperity, guard_alert, reputation,
        factions_json, rumors_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      newCampaignId,
      loc.name,
      loc.region || "",
      loc.dangerLevel || "medium",
      loc.description || "",
      loc.populationSize || "Asentamiento local",
      loc.orderLevel ?? 55,
      loc.prosperity ?? 50,
      loc.guardAlert ?? 15,
      loc.reputation ?? 0,
      JSON.stringify(loc.factions || []),
      JSON.stringify(loc.rumors || []),
      loc.updatedAt || now
    );
  }

  for (const cl of bundle.clocks || []) {
    db.prepare(
      `INSERT INTO clocks (id, campaign_id, title, segments, filled, hidden, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      newCampaignId,
      cl.title,
      cl.segments ?? 6,
      cl.filled ?? 0,
      cl.hidden ? 1 : 0,
      cl.description || ""
    );
  }

  for (const ch of bundle.chapters || []) {
    db.prepare(
      `INSERT INTO chapters (id, campaign_id, chapter_number, title, summary, in_world_time, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      newCampaignId,
      ch.chapterNumber,
      ch.title,
      ch.summary,
      ch.inWorldTime || "",
      ch.createdAt || now
    );
  }

  const imported = getCampaignBundle(newCampaignId);
  if (!imported) throw new Error("Error importando campaña.");
  return imported;
}

export function upsertClock(
  campaignId: string,
  clock: {
    title: string;
    segments?: number;
    delta?: number;
    filled?: number;
    hidden?: boolean;
    description?: string;
  }
): void {
  const db = getDb();
  const existing = db
    .prepare(
      "SELECT * FROM clocks WHERE campaign_id = ? AND lower(title) = lower(?)"
    )
    .get(campaignId, clock.title) as Record<string, unknown> | undefined;

  if (existing) {
    const segs = clock.segments ?? Number(existing.segments);
    const prevFilled = Number(existing.filled);
    const nextFilled = Math.max(
      0,
      Math.min(
        segs,
        typeof clock.filled === "number" ? clock.filled : prevFilled + (clock.delta ?? 0)
      )
    );
    db.prepare(
      `UPDATE clocks SET segments = ?, filled = ?, hidden = ?, description = ? WHERE id = ?`
    ).run(
      segs,
      nextFilled,
      clock.hidden !== undefined ? (clock.hidden ? 1 : 0) : Number(existing.hidden),
      clock.description || String(existing.description),
      String(existing.id)
    );
    return;
  }

  const segs = clock.segments ?? 6;
  const filled = Math.max(0, Math.min(segs, clock.filled ?? clock.delta ?? 0));
  db.prepare(
    `INSERT INTO clocks (id, campaign_id, title, segments, filled, hidden, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    campaignId,
    clock.title,
    segs,
    filled,
    clock.hidden ? 1 : 0,
    clock.description || ""
  );
}

export function upsertCompanion(
  campaignId: string,
  companion: Omit<Companion, "id" | "campaignId"> & { id?: string }
): void {
  const db = getDb();
  const rows = db
    .prepare("SELECT id, data_json FROM companions WHERE campaign_id = ?")
    .all(campaignId) as { id: string; data_json: string }[];

  const match = rows.find((r) => {
    const parsed = JSON.parse(r.data_json) as Companion;
    return parsed.name.toLowerCase() === companion.name.toLowerCase();
  });

  if (match) {
    const prev = JSON.parse(match.data_json) as Companion;
    const updated: Companion = { ...prev, ...companion, id: match.id, campaignId };
    db.prepare("UPDATE companions SET data_json = ? WHERE id = ?").run(
      JSON.stringify(updated),
      match.id
    );
    return;
  }

  const id = companion.id || crypto.randomUUID();
  const created: Companion = { ...companion, id, campaignId };
  db.prepare(
    "INSERT INTO companions (id, campaign_id, data_json) VALUES (?, ?, ?)"
  ).run(id, campaignId, JSON.stringify(created));
}

export function removeCompanion(campaignId: string, companionId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM companions WHERE campaign_id = ? AND id = ?").run(
    campaignId,
    companionId
  );
}

export function saveLocationsBatch(locations: LocationRecord[]): void {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `UPDATE locations SET
      order_level = ?, prosperity = ?, guard_alert = ?, reputation = ?,
      factions_json = ?, rumors_json = ?, updated_at = ?
     WHERE id = ?`
  );
  for (const loc of locations) {
    stmt.run(
      loc.orderLevel,
      loc.prosperity,
      loc.guardAlert,
      loc.reputation,
      JSON.stringify(loc.factions || []),
      JSON.stringify(loc.rumors || []),
      now,
      loc.id
    );
  }
}
