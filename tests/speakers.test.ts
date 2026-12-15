import assert from "node:assert/strict";
import test from "node:test";
import { buildSpeakers, dialogueStart, labelForDisplay, segmentNarration } from "../src/lib/speakers";
import { CampaignBundle } from "../src/types/game";

function npc(id: string, name: string, discovered = true, portrait?: string) {
  return { id, name, statblock: { discovered, tokenImageUrl: portrait } };
}

const bundle = {
  campaign: {
    scene: {
      present: [
        { label: "el tabernero, calvo y con delantal", name: "Varek Holt", known: false },
        { label: "marineros borrachos", count: 4, known: false },
      ],
    },
  },
  companions: [{ id: "c1", name: "Aldric Vane" }],
  npcs: [npc("n1", "Gideon el Rancio", true, "/api/assets/g.png"), npc("n2", "Varek Holt", false), npc("n3", "Aldric Vane"), npc("n4", "Lyra Penn", false)],
} as unknown as CampaignBundle;

test("speakers: known people by name, strangers by how they look, never an unknown name", () => {
  const speakers = buildSpeakers(bundle);
  const keys = speakers.map((s) => `${s.display}|${s.known}`);
  assert.deepEqual(keys.sort(), ["Aldric Vane|true", "Gideon el Rancio|true", "Tabernero|false"].sort());
  assert.equal(speakers.find((s) => s.display === "Gideon el Rancio")?.portrait, "/api/assets/g.png");
  assert.equal(labelForDisplay("la mujer del capuchón gris, junto al fuego"), "Mujer del capuchón gris");
});

test("dialogue detection ignores the heading dash", () => {
  assert.equal(dialogueStart("**Puerta de Baldur** — *Día 1, Anochecer*"), -1);
  assert.equal(dialogueStart("La niebla lo cubre todo."), -1);
  assert.ok(dialogueStart("Gideon te mira. —Bienvenida —dice.") > 0);
  assert.equal(dialogueStart("—¿Otra jarra? —pregunta."), 0);
  assert.ok(dialogueStart("Te dice: «Cuidado con el puerto».") > 0);
});

test("each paragraph goes to the person named closest to the talking", () => {
  const speakers = buildSpeakers(bundle);
  const text = [
    "**La Sirena Sedienta** — *Día 1*",
    "El local huele a humo y a cerveza agria.",
    "Gideon deja la jarra sobre la mesa. —Aquí no queremos problemas —gruñe.",
    "—Ni yo —añade el tabernero, secándose las manos, mientras Aldric observa en silencio.",
    "Aldric se encoge de hombros. —Vámonos.",
    "Lyra Penn entra sin decir nada.",
  ].join("\n\n");
  const segs = segmentNarration(text, speakers);
  assert.deepEqual(
    segs.map((s) => [s.speaker?.display ?? "DM", s.paragraphs.length]),
    [["DM", 2], ["Gideon el Rancio", 1], ["Tabernero", 1], ["Aldric Vane", 1], ["DM", 1]]
  );
});

test("a first name alone counts, unless two people share it", () => {
  const two = {
    ...bundle,
    npcs: [npc("a", "Gideon el Rancio"), npc("b", "Gideon Marsh")],
    companions: [],
  } as unknown as CampaignBundle;
  const segs = segmentNarration("—Fuera de aquí —dice Gideon.", buildSpeakers(two));
  assert.equal(segs[0].speaker, null);
});

test("the hero's own lines in the narration are the hero's, not the person they talk to", () => {
  const speakers = buildSpeakers({
    campaign: { scene: null },
    companions: [],
    npcs: [npc("e", "Eamon")],
  } as unknown as CampaignBundle);
  const text = [
    "\"Buenas noches, señora,\" dice con voz ronca. \"Soy Eamon, el dueño de esta taberna.\"",
    "Te inclinas sobre la barra. \"Encantada de conocerte, Eamon,\" respondes con firmeza.",
    "Eamon frunce el ceño. \"Ah, sí, ese enano,\" responde pensativo.",
  ].join("\n\n");
  assert.deepEqual(
    segmentNarration(text, speakers).map((s) => s.speaker?.key),
    ["npc:e", "hero", "npc:e"]
  );
});

test("hero lines tagged before the quote, and other people's lines are left alone", () => {
  const speakers = buildSpeakers({ campaign: { scene: null }, companions: [], npcs: [npc("e", "Eamon")] } as unknown as CampaignBundle);
  const seg = (t: string) => segmentNarration(t, speakers)[0].speaker?.key ?? "dm";
  assert.equal(seg("Le preguntas a Eamon: «¿Quién dejó la insignia?»"), "hero");
  assert.equal(seg("—No lo sé —responde Eamon mientras preguntas con la mirada."), "npc:e");
  assert.equal(seg("Eamon te observa en silencio."), "dm");
});

test("portrait prompts: gender and looks from the Spanish description", async () => {
  const { guessGender, traitsInEnglish, shortPaintPrompt, npcSubject } = await import("../src/lib/portraitPrompt");
  assert.equal(guessGender("tabernero", "un hombre robusto de pelo canoso"), "male");
  assert.equal(guessGender("la tabernera del puerto"), "female");
  assert.equal(guessGender("figura misteriosa"), undefined);
  assert.deepEqual(traitsInEnglish("hombre robusto de pelo canoso y manos callosas"), ["grey hair", "stout, heavy-set", "weathered skin"]);
  const eamon = npcSubject(
    { name: "Eamon", title: "tabernero", description: "Un hombre robusto de pelo canoso y manos callosas.", statblock: {}, secrets: "Esconde contrabando" } as never,
    { nameKnown: true }
  );
  const prompt = shortPaintPrompt(eamon);
  assert.match(prompt, /^Dark fantasy oil painting, head and shoulders portrait of a man, innkeeper in a stained apron\. grey hair/);
  assert.doesNotMatch(prompt, /contrabando/, "secrets never reach the painter");
});
