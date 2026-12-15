export type AbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type SkillKey =
  | "athletics"
  | "acrobatics"
  | "sleight_of_hand"
  | "stealth"
  | "arcana"
  | "history"
  | "investigation"
  | "nature"
  | "religion"
  | "animal_handling"
  | "insight"
  | "medicine"
  | "perception"
  | "survival"
  | "deception"
  | "intimidation"
  | "performance"
  | "persuasion";

export type ConditionKey =
  | "blinded"
  | "charmed"
  | "deafened"
  | "frightened"
  | "grappled"
  | "incapacitated"
  | "invisible"
  | "paralyzed"
  | "petrified"
  | "poisoned"
  | "prone"
  | "restrained"
  | "stunned"
  | "unconscious"
  | "bleeding";

export type CombatZone = "melee" | "near" | "far";

export type AdvantageMode = "normal" | "advantage" | "disadvantage";

export interface InventoryItem {
  id: string;
  name: string;
  type: "weapon" | "armor" | "consumable" | "quest" | "misc";
  quantity: number;
  equipped: boolean;
  description: string;
  damageDice?: string;
  damageType?: string;
  attackAbility?: AbilityKey;
  acBase?: number;
  acBonus?: number;
  maxDexBonus?: number | null;
  effect?: string;
}

export interface Spell {
  id: string;
  name: string;
  level: number; // 0 = Truco (Cantrip), 1..9
  school: string;
  description: string;
  damageDice?: string;
  castingTime: string;
  range: string;
  /** Chosen in the action bar for this cast only: the slot level to spend (upcasting). Never saved. */
  castAtLevel?: number;
}

export interface SpellSlotLevel {
  max: number;
  current: number;
}

export type SpellSlotTracker = Record<string, SpellSlotLevel>;

export interface CharacterFeature {
  name: string;
  description: string;
}

export type CharacterGender = "female" | "male" | "neutral";

export interface Character {
  id: string;
  campaignId: string;
  name: string;
  /** How the DM refers to the hero (Spanish agreement: cansada / cansado). Missing in old saves. */
  gender?: CharacterGender;
  race: string;
  className: string;
  background: string;
  alignment: string;
  level: number;
  xp: number;
  abilities: Record<AbilityKey, number>;
  maxHp: number;
  currentHp: number;
  tempHp: number;
  ac: number;
  speed: number;
  hitDieType: number; // 6, 8, 10, 12
  hitDiceMax: number;
  hitDiceCurrent: number;
  savingThrowProficiencies: AbilityKey[];
  skillProficiencies: SkillKey[];
  expertise: SkillKey[];
  conditions: ConditionKey[];
  deathSaves?: { successes: number; failures: number; stabilized?: boolean };
  gold: number;
  inventory: InventoryItem[];
  spells: Spell[];
  spellSlots: SpellSlotTracker;
  spellcastingAbility?: AbilityKey;
  features: CharacterFeature[];
  backstory: string;
  appearance: string;
  tokenModelUrl?: string;
  tokenImageUrl?: string;
  /** Spells and features that change the sheet while they last (Mage Armor, Shield). */
  activeEffects?: ActiveEffect[];
  /** The concentration spell being held, if any: a second one or a failed CON save ends it. */
  concentration?: ConcentrationState;
  /** BG3-style reaction toggles: the engine spends the reaction on its own when the trigger happens. */
  reactionPrefs?: ReactionPrefs;
  /** Arcane Recovery spent since the last long rest. */
  arcaneRecoveryUsed?: boolean;
}

export interface ActiveEffect {
  id: string;
  key: "mage_armor" | "shield" | "custom";
  name: string;
  /** Replaces the unarmoured base AC (Mage Armor: 13 + DEX). */
  acBase?: number;
  acBonus?: number;
  /** Combat round at whose start the effect ends (Shield lasts until your next turn). */
  untilRound?: number;
}

export interface ConcentrationState {
  spellId?: string;
  spellName: string;
  /** Condition the spell put on its victims (Web: restrained), lifted when concentration ends. */
  condition?: ConditionKey;
  affectedIds?: string[];
}

export interface ReactionPrefs {
  /** Cast Shield when +5 AC turns a hit into a miss. */
  shield?: boolean;
  /** Cast Counterspell against an enemy spell within 60 ft. */
  counterspell?: boolean;
  /** Strike an enemy that leaves your reach without disengaging. */
  opportunity?: boolean;
}

export interface Companion {
  id: string;
  campaignId: string;
  name: string;
  role: string;
  maxHp: number;
  currentHp: number;
  ac: number;
  attackBonus: number;
  damageDice: string;
  loyalty: number; // -100 to 100
  personality: string;
  notes: string;
  /** Portrait shown when they speak in the chronicle. */
  tokenImageUrl?: string;
}

export interface TerrainFeature {
  id: string;
  name: string;
  zone: CombatZone;
  effect: string;
  used?: boolean;
}

export type BattlemapBiome =
  | "tavern"
  | "warehouse"
  | "street"
  | "forest"
  | "dungeon"
  | "crypt"
  | "cave"
  | "camp"
  | "throne"
  | "bridge";

export type BattlemapPropType =
  | "table"
  | "barrel"
  | "crate"
  | "pillar"
  | "wall"
  | "tree"
  | "rock"
  | "campfire"
  | "brazier"
  | "balcony"
  | "water"
  | "cart"
  | "altar"
  | "counter"
  | "chandelier"
  | "shelf"
  | "statue"
  | "sarcophagus"
  | "tent"
  | "throne"
  | "well"
  | "stall"
  | "bush"
  | "haystack"
  | "ladder"
  | "door"
  | "log";

/** What the DM (AI) and the player can do with a prop beyond using it as cover. */
export type BattlemapPropTag =
  | "climbable"
  | "flammable"
  | "breakable"
  | "toppleable"
  | "hanging"
  | "pushable"
  | "hiding"
  | "fire_source";

export interface BattlemapProp {
  id: string;
  type: BattlemapPropType;
  x: number;
  y: number;
  elevation?: number;
  blocksMovement: boolean;
  cover: "none" | "half" | "three_quarters";
  label?: string;
  tags?: BattlemapPropTag[];
  /** Rotation hint for elongated props (counters, logs, carts): 0 = horizontal, 1 = vertical. */
  orient?: 0 | 1;
}

/**
 * Terrain codes, one char per tile (rows of strings in BattlemapState.terrain):
 * "." floor · "," path / carpet / road · "#" wall or solid rock · "~" shallow water (difficult)
 * "w" deep water or chasm (impassable on foot) · "^" high ground (elevation 1: balcony, ledge, dais)
 * "R" roof (elevation 2) · "=" stairs / ramp (connects heights) · ":" rubble (difficult) · "g" grass / undergrowth
 */
export type BattlemapTerrainCode = "." | "," | "#" | "~" | "w" | "^" | "R" | "=" | ":" | "g";

export type BattlemapSurfaceType = "fire" | "grease" | "water" | "difficult" | "blood" | "scorch";

export interface BattlemapSurface {
  id: string;
  type: BattlemapSurfaceType;
  x: number;
  y: number;
}

export interface BattlemapState {
  biome: BattlemapBiome;
  cols: number;
  rows: number;
  tileSizeFt: number; // 5 ft standard D&D 5e
  props: BattlemapProp[];
  surfaces?: BattlemapSurface[];
  floorImageUrl?: string;
  title?: string;
  /** Rows of BattlemapTerrainCode chars. Absent on legacy maps (everything is floor). */
  terrain?: string[];
  /** Stable key of the place this map belongs to: same place + area = same map. */
  mapKey?: string;
  seed?: number;
  areaName?: string;
  /** Features the DM described for this place, kept so the map can be rebuilt in another biome. */
  features?: string[];
  /** small 14×11 · medium 16×12 · large 22×16 · huge 30×21, chosen from the place and the crowd. */
  mapSize?: "small" | "medium" | "large" | "huge";
  /** Ids of the props the generator created, so destroyed ones can be remembered between visits. */
  basePropIds?: string[];
  spawns?: { player: Array<{ x: number; y: number }>; enemy: Array<{ x: number; y: number }> };
}

/** What a place remembers from previous fights there (destroyed props, scorch marks, blood). */
export interface BattlemapMemory {
  removedPropIds: string[];
  surfaces: BattlemapSurface[];
}

export interface ActionEconomy {
  actionUsed: boolean;
  bonusActionUsed: boolean;
  movementUsed: boolean;
  movementRemaining?: number;
  movementFtRemaining?: number;
  reactionUsed: boolean;
}

export interface Combatant {
  id: string;
  name: string;
  kind: "player" | "companion" | "enemy";
  initiative: number;
  maxHp: number;
  currentHp: number;
  ac: number;
  zone: CombatZone;
  x?: number;
  y?: number;
  elevation?: number;
  facing?: number;
  tokenModelUrl?: string;
  tokenImageUrl?: string;
  conditions: ConditionKey[];
  cover?: boolean;
  surprised?: boolean;
  dodging?: boolean;
  disengaged?: boolean;
  hidden?: boolean;
  raging?: boolean;
  reactionUsed?: boolean;
  morale?: "steady" | "shaken" | "broken";
  attackBonus?: number;
  damageDice?: string;
  notes?: string;
  /** Where on the map this unit starts ("altar", "escalinata"): groups gather around it. */
  anchor?: string;
  /** What the player sees when examining an enemy: type, abilities, equipment, traits. */
  statBlock?: EnemyStatBlock;
  /** Gave up (broken morale with nowhere to run): out of the fight, still alive. */
  surrendered?: boolean;
}

export interface StatBlockEntry {
  name: string;
  description: string;
}

export interface EnemyStatBlock {
  creatureType?: string;
  size?: string;
  /** Challenge rating as written in 5e ("1/4", "2"). */
  cr?: string;
  speedFt?: number;
  abilities?: Record<AbilityKey, number>;
  senses?: string;
  equipment?: string[];
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
  conditionImmunities?: string[];
  traits?: StatBlockEntry[];
  actions?: StatBlockEntry[];
  reactions?: StatBlockEntry[];
  /** Built from the numbers alone: no catalogued creature or DM description behind it. */
  inferred?: boolean;
}

export interface CombatState {
  active: boolean;
  phase?: "player_turn" | "npc_turn" | "ended";
  round: number;
  turnIndex: number;
  combatants: Combatant[];
  terrainFeatures?: TerrainFeature[];
  battlemap?: BattlemapState;
  actionEconomy?: ActionEconomy;
  recentEvents?: string[];
  /** A hit that is waiting for the player to throw the damage dice. */
  pendingDamage?: PendingDamage;
  /** Every event of this fight, for the combat log (recentEvents only keeps the last few). */
  log?: string[];
  /** Spoils of the fight just won, waiting for the player to pick what to take. */
  pendingLoot?: CombatLoot;
}

export interface LootEntry {
  id: string;
  /** Who it came from ("Cultista 2", "El alijo del altar"). */
  from: string;
  item: Omit<InventoryItem, "id" | "equipped">;
  /** Rough value in gold, to help choosing. */
  valueGp?: number;
}

export interface CombatLoot {
  id: string;
  title: string;
  gold: number;
  items: LootEntry[];
}

export interface PendingDamage {
  id: string;
  source: "weapon" | "spell";
  /** Weapon or spell name. */
  sourceName: string;
  targetId: string;
  targetName: string;
  /** Dice the player throws, already doubled on a critical (e.g. "2d8"). */
  dice: string;
  modifier: number;
  /** Extra dice the server adds (Sneak Attack), when they differ from the main dice. */
  extraDice?: string;
  extraLabel?: string;
  damageType: string;
  critical: boolean;
  attackTotal: number;
  targetAc: number;
}

export interface PendingRoll {
  id: string;
  kind: "skill" | "ability" | "saving_throw" | "attack" | "damage" | "initiative";
  label: string;
  ability?: AbilityKey;
  skill?: SkillKey;
  dc?: number;
  formula?: string;
  advantage: AdvantageMode;
  reason: string;
  originalAction: string;
}

export interface RollResult {
  rollId: string;
  label: string;
  diceFormula: string;
  rawRolls: number[];
  chosenRoll: number;
  modifier: number;
  total: number;
  dc?: number;
  success?: boolean;
  critical: "nat20" | "nat1" | null;
  advantage: AdvantageMode;
  advantageReasons?: string[];
  luckyReroll?: boolean;
  damageRoll?: {
    formula: string;
    total: number;
    damageType: string;
    sneakAttackAdded?: boolean;
  };
  reason: string;
}

export interface NpcStatblock {
  maxHp: number;
  currentHp: number;
  ac: number;
  attackBonus: number;
  damageDice: string;
  role: string;
  /** Physical appearance of this NPC */
  appearance?: string;
  /** Core personality traits & mannerisms */
  personality?: string;
  /** What this NPC likes / responds well to */
  likes?: string[];
  /** What this NPC dislikes / offends them */
  dislikes?: string[];
  /** What they love talking about: steering the talk there wins them over */
  topics?: string[];
  /** How they are in intimacy; the crudeness level sets how graphic the narrator is about it */
  intimacy?: string;
  /** Personal side-quest hook (especially for recruitable companions) */
  personalQuest?: string;
  /** Real objective contents carried by this NPC (empty array = nothing of value!) */
  pockets?: string[];
  /** Whether this NPC could potentially join the player as a companion */
  recruitable?: boolean;
  /** Narrative archetype in the forged world */
  archetype?: "antagonist" | "companion_candidate" | "faction_leader" | "local" | "wanderer";
  /** Fog of Discovery: false until the player meets or hears of them */
  discovered?: boolean;
  /** Progressive knowledge: true once player fought them, recruited them, or uncovered deeper info */
  insightsRevealed?: boolean;
  combatStatsRevealed?: boolean;
  tokenModelUrl?: string;
  tokenImageUrl?: string;
}

export interface NpcMemory {
  date: string;
  summary: string;
  impact: "positive" | "negative" | "neutral" | "fear";
}

export interface NpcRecord {
  id: string;
  campaignId: string;
  name: string;
  title: string;
  disposition: number; // -100 hostile to +100 loyal (overall)
  trust: number; // -100 to +100 (Lealtad / Confianza)
  affection?: number; // 0 to 100 (Amor / Afecto)
  fear: number; // 0 to 100
  respect: number; // -100 to +100
  status: "alive" | "dead" | "missing" | "unknown";
  location: string;
  description: string;
  agenda: string;
  secrets: string;
  statblock: NpcStatblock;
  memories: NpcMemory[];
  updatedAt: string;
}

export interface QuestRecord {
  id: string;
  campaignId: string;
  title: string;
  status: "unoffered" | "offered" | "active" | "completed" | "failed" | "declined";
  description: string;
  objectives: { text: string; done: boolean }[];
  /** The hero's own quest, born from their backstory. */
  personal?: boolean;
  /** DM-only truth behind the quest and how it unfolds; never shown to the player. */
  secret?: string;
  updatedAt: string;
}

export interface SettlementRumor {
  text: string;
  heat: 1 | 2 | 3; // 1 = local whisper, 2 = town-wide, 3 = regional notoriety
  createdAt: string;
}

export interface LocationShopItem {
  name: string;
  priceGold: number;
  note?: string;
}

export interface LocationRecord {
  id: string;
  campaignId: string;
  name: string;
  region: string;
  dangerLevel: "safe" | "low" | "medium" | "high" | "deadly";
  description: string;
  populationSize: string;
  governor?: string;
  economy?: string;
  shopItems?: LocationShopItem[];
  connectedTo?: string[];
  discovered?: boolean;
  orderLevel: number; // 0 (anarchy) to 100 (iron law)
  prosperity: number; // 0 (ruined) to 100 (booming)
  guardAlert: number; // 0 (calm) to 100 (lockdown/manhunt)
  reputation: number; // -100 (hunted/reviled) to +100 (revered hero)
  factions: string[];
  rumors: SettlementRumor[];
  updatedAt: string;
}

export interface ThreatClock {
  id: string;
  campaignId: string;
  title: string;
  segments: number;
  filled: number;
  hidden: boolean;
  description: string;
}

export interface ChapterRecord {
  id: string;
  campaignId: string;
  chapterNumber: number;
  title: string;
  summary: string;
  inWorldTime: string;
  createdAt: string;
}

export type CampaignTone =
  | "classic_fantasy"
  | "grimdark"
  | "political_intrigue"
  | "villain_conquest"
  | "dark_comedy";

export type CampaignLethality = "heroic" | "balanced" | "brutal";

export type ContentRating = "standard" | "mature_dark" | "unfiltered_fade" | "unfiltered";

/** Someone in the current scene, as the hero perceives them. */
export interface ScenePresence {
  /** How the hero sees them: "el tabernero, calvo y con delantal". Never relies on knowing the name. */
  label: string;
  /** Their real name when there is one (a known NPC or someone named in the story). */
  name?: string;
  /** Whether the hero knows that name; if not, the DM must not use it until they introduce themselves. */
  known: boolean;
  /** For groups: "3 guardias del Puño Llameante". */
  count?: number;
  attitude?: string;
}

/** Where exactly the hero is and what is around them right now. Kept up to date after every narration. */
export interface SceneState {
  /** Precise spot: "Taberna La Sirena Sedienta, Ciudad Baja". */
  place: string;
  /** The settlement or region it belongs to (the campaign's current location). */
  settlement: string;
  /** Established look of the place: light, noise, crowd. */
  description: string;
  present: ScenePresence[];
  /** Concrete details already established (by narration or by the DM out of character); must not be contradicted. */
  facts: string[];
  /** Nearby spots the hero can go to from here. */
  exits: string[];
  updatedAt: string;
}

export interface Campaign {
  id: string;
  title: string;
  setting: string;
  tone: CampaignTone;
  lethality: CampaignLethality;
  contentRating: ContentRating;
  worldSummary: string;
  currentLocation: string;
  inWorldTime: string;
  dmNotes: string;
  combatState: CombatState;
  pendingRoll: PendingRoll | null;
  /** Current scene; missing until the first narration of a game is read (older games get it on their next turn). */
  scene?: SceneState | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageMetadata {
  rollResult?: RollResult;
  stateChanges?: string[];
  suggestedActions?: string[];
  modelUsed?: string;
  pendingRoll?: PendingRoll;
  /** Passages of the player's books consulted for this turn ("Manual del Jugador, p. 195 — Presa"). */
  sources?: string[];
}

export interface ChatMessage {
  id: string;
  campaignId: string;
  role: "user" | "assistant" | "system";
  content: string;
  metadata?: MessageMetadata;
  createdAt: string;
}

export type AIProviderType =
  | "local_lmstudio"
  | "local_ollama"
  | "gemini"
  | "openrouter"
  | "openai_compatible";

export interface RoleModelConfig {
  provider: AIProviderType;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface AppSettings {
  sameModelForBoth: boolean;
  referee: RoleModelConfig;
  narrator: RoleModelConfig;
  geminiApiKey: string;
  openrouterApiKey: string;
  customApiKey: string;
  geminiSafetyLevel: "BLOCK_NONE" | "BLOCK_ONLY_HIGH" | "BLOCK_MEDIUM_AND_ABOVE";
  narratorStyle: "concise" | "balanced" | "literary";
  uiLanguage: "es" | "en";
  /** The DM's portrait in the chronicle, shared by every game (a hooded figure when missing). */
  dmPortraitUrl?: string;
}

export interface CampaignBundle {
  campaign: Campaign;
  character: Character;
  companions: Companion[];
  messages: ChatMessage[];
  npcs: NpcRecord[];
  quests: QuestRecord[];
  locations: LocationRecord[];
  clocks: ThreatClock[];
  chapters: ChapterRecord[];
}
