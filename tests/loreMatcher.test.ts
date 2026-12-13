import assert from "node:assert/strict";
import test from "node:test";
import { buildLoreMatcher, LoreIndex, segmentLoreText } from "../src/lib/loreMatcher";

const lore = {
  npcs: [
    { name: "Capitán Harlen", status: "alive" },
    { name: "Mirela la Posadera", status: "alive" },
    { name: "Lord Corvus", status: "alive" },
    { name: "Lady Corvus", status: "alive" },
  ],
  locations: [{ name: "Puerta de Baldur (Costa de la Espada)" }, { name: "Elturel" }],
  items: [{ name: "Espada Larga" }],
  spells: [{ name: "Proyectil Mágico" }],
  quests: [{ title: "El Sello Negro" }],
} as unknown as LoreIndex;

const matched = (text: string) =>
  segmentLoreText(text, buildLoreMatcher(lore))
    .filter((s) => s.entity)
    .map((s) => [s.text, s.entity!.name]);

test("matches full names and distinctive NPC name parts", () => {
  assert.deepEqual(matched("Le pregunto a Harlen por Mirela"), [
    ["Harlen", "Capitán Harlen"],
    ["Mirela", "Mirela la Posadera"],
  ]);
  assert.deepEqual(matched("Saludo al Capitán Harlen"), [["Capitán Harlen", "Capitán Harlen"]]);
});

test("is accent-insensitive in both directions", () => {
  assert.deepEqual(matched("lanzo proyectil magico"), [["proyectil magico", "Proyectil Mágico"]]);
  assert.deepEqual(matched("Voy a Élturel"), [["Élturel", "Elturel"]]);
});

test("matches a location by its base name and prefers the longest alias", () => {
  assert.deepEqual(matched("Viajo a Puerta de Baldur mañana"), [
    ["Puerta de Baldur", "Puerta de Baldur (Costa de la Espada)"],
  ]);
});

test("ignores titles, ambiguous parts and partial words", () => {
  assert.deepEqual(matched("Hablo con el capitán de la guardia"), []);
  assert.deepEqual(matched("Busco a Corvus"), []); // shared by Lord and Lady Corvus
  assert.deepEqual(matched("Harlenito no existe"), []);
});

test("keeps the surrounding text intact", () => {
  const segs = segmentLoreText("Desenvaino la Espada Larga, despacio.", buildLoreMatcher(lore));
  assert.equal(segs.map((s) => s.text).join(""), "Desenvaino la Espada Larga, despacio.");
});
