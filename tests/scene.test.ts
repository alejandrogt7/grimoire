import assert from "node:assert/strict";
import test from "node:test";
import { applySceneUpdate, emptyScene, formatScene, matchNpc } from "../src/lib/scene";
import { buildInformationFogNpcSection } from "../src/lib/simulation";
import { NpcRecord, SceneState } from "../src/types/game";

const npcs = [
  { name: "Gideon el Rancio", discovered: false },
  { name: "Berenice Vane", discovered: true },
];
const city = "Puerta de Baldur (Baldur's Gate)";

function makeNpc(o: Partial<NpcRecord> & { name: string }): NpcRecord {
  return {
    id: o.name,
    campaignId: "c",
    title: "Vecino",
    disposition: 0,
    trust: 0,
    fear: 0,
    respect: 0,
    status: "alive",
    location: city,
    description: "",
    agenda: "",
    secrets: "",
    statblock: { maxHp: 10, currentHp: 10, ac: 10, attackBonus: 2, damageDice: "1d6", role: "Civil" },
    memories: [],
    updatedAt: "",
    ...o,
  };
}

test("names are linked to world records; invented names are dropped; the hero's knowledge is kept", () => {
  const scene = applySceneUpdate(
    null,
    {
      place: "Taberna La Sirena Sedienta, Ciudad Baja",
      description: "Humo, ruido de dados y marineros.",
      present: [
        { label: "el tabernero, calvo y con delantal", name: "Gideon" },
        { label: "una capitana de la guardia", name: "Berenice Vane" },
        { label: "un encapuchado en la esquina", name: "Malakar Sombrío" },
        { label: "guardias del Puño Llameante", name: "guardia", count: 3 },
      ],
      addFacts: ["Dos guardias vigilan la entrada."],
    },
    { settlement: city, npcs, sourceText: "El tabernero seca un vaso. Una capitana bebe sola." }
  );
  assert.equal(scene.place, "Taberna La Sirena Sedienta, Ciudad Baja");
  const tabernero = scene.present[0];
  assert.equal(tabernero.name, "Gideon el Rancio");
  assert.equal(tabernero.known, false, "the hero has not heard Gideon's name");
  assert.equal(scene.present[1].known, true, "Berenice was already met");
  assert.equal(scene.present[2].name, undefined, "a name nobody said is not kept");
  assert.equal(scene.present[3].name, undefined, "a role is not a name");
  assert.equal(scene.present[3].count, 3);

  // Hearing the name makes it known; facts accumulate without duplicates; missing fields keep their value.
  const next = applySceneUpdate(
    scene,
    { present: [{ label: "el tabernero", name: "Gideon el Rancio" }], addFacts: ["dos guardias vigilan la entrada", "La puerta trasera da a un callejón."] },
    { settlement: city, npcs, sourceText: "«Me llamo Gideon», dice el tabernero." }
  );
  assert.equal(next.present[0].known, true);
  assert.equal(next.place, scene.place);
  assert.equal(next.description, scene.description);
  assert.deepEqual(next.facts, ["Dos guardias vigilan la entrada.", "La puerta trasera da a un callejón."]);

  // Another settlement starts from scratch.
  const moved = applySceneUpdate(next, {}, { settlement: "Aguas Profundas", npcs, sourceText: "" });
  assert.equal(moved.present.length, 0);
  assert.equal(moved.facts.length, 0);
});

test("the player's view of the scene never carries a name the hero has not learnt", () => {
  const scene: SceneState = {
    ...emptyScene(city),
    place: "Taberna La Sirena Sedienta",
    present: [
      { label: "el tabernero calvo", name: "Gideon el Rancio", known: false },
      { label: "capitana de la guardia", name: "Berenice Vane", known: true, attitude: "vigilante" },
    ],
  };
  const player = formatScene(scene, "player");
  assert.ok(!player.includes("Gideon"));
  assert.ok(player.includes("el tabernero calvo"));
  assert.ok(player.includes("Berenice Vane"));
  const dm = formatScene(scene, "dm");
  assert.match(dm, /en realidad es Gideon el Rancio \[el héroe NO sabe su nombre/);
  assert.match(formatScene(null, "dm"), /aún sin fijar/);
});

test("matchNpc finds a record by first name but not by a short or unrelated word", () => {
  assert.equal(matchNpc("Gideon", npcs)?.name, "Gideon el Rancio");
  assert.equal(matchNpc("el", npcs), undefined);
  assert.equal(matchNpc("Bertrand", npcs), undefined);
});

test("only people in the scene get full cards; the rest of the city is fogged; the player sees only who they met", () => {
  const people = [
    makeNpc({ name: "Gideon el Rancio", title: "Tabernero", secrets: "Vende información al Gremio", statblock: { maxHp: 10, currentHp: 10, ac: 10, attackBonus: 2, damageDice: "1d6", role: "Civil", discovered: false } }),
    makeNpc({ name: "Lyra Penn", title: "Mercader de reliquias", secrets: "Falsifica reliquias", statblock: { maxHp: 9, currentHp: 9, ac: 10, attackBonus: 1, damageDice: "1d4", role: "Civil", discovered: false } }),
    makeNpc({ name: "Berenice Vane", title: "Capitana de la guardia", trust: 45, statblock: { maxHp: 30, currentHp: 30, ac: 16, attackBonus: 5, damageDice: "1d8+3", role: "Guardia", discovered: true } }),
  ];
  const scene: SceneState = {
    ...emptyScene(city),
    place: "Taberna La Sirena Sedienta",
    present: [{ label: "el tabernero calvo", name: "Gideon el Rancio", known: false }],
  };

  const dm = buildInformationFogNpcSection(people, city, "", scene, "dm");
  const [inScene, rest] = dm.split("[EN ESTA ZONA PERO FUERA DE LA ESCENA");
  assert.ok(inScene.includes("Gideon el Rancio") && inScene.includes("SECRETO DM: Vende información"));
  assert.ok(inScene.includes("el héroe NO sabe su nombre"));
  assert.ok(!inScene.includes("Lyra Penn"), "someone elsewhere in the city is not in the scene");
  assert.ok(rest.includes("Lyra Penn") && rest.includes("[DESCONOCIDO para el héroe]"));
  assert.ok(!rest.includes("Falsifica"), "off-scene people carry no secrets into the prompt");

  const player = buildInformationFogNpcSection(people, city, "", scene, "player");
  assert.ok(player.includes("Berenice Vane") && player.includes("confía en ti"));
  assert.ok(!player.includes("Gideon") && !player.includes("Lyra"));
  assert.ok(!player.includes("SECRETO") && !player.includes("Ficha"));
});
