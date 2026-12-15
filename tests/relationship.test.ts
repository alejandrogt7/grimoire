import { test } from "node:test";
import assert from "node:assert/strict";
import { affectionStage, nextAffectionStage, paceDelta, paceInitial } from "../src/lib/relationship";
import { toneInstructions } from "../src/lib/ai/prompts";
import { CampaignBundle } from "../src/types/game";

test("bonds grow slowly, slower the closer someone is, and losses still hurt", () => {
  assert.equal(paceDelta(10, 15), 6, "a generous +15 becomes the per-scene cap");
  assert.equal(paceDelta(50, 6), 4);
  assert.equal(paceDelta(80, 6), 2);
  assert.equal(paceDelta(95, 10), 2);
  assert.equal(paceDelta(97, 1), 1, "a kind gesture always counts a little");
  assert.equal(paceDelta(90, -30), -12);
  assert.equal(paceDelta(40, 0), 0);
  assert.equal(paceDelta(40, undefined), 0);
  assert.equal(paceInitial(60), 15, "a new acquaintance is no soulmate");
  assert.equal(paceInitial(-50), -30);
});

test("affection stages and what is left to the next", () => {
  assert.equal(affectionStage(0).label, "Indiferencia");
  assert.equal(affectionStage(45).label, "Cariño");
  assert.equal(affectionStage(100).label, "Devoción");
  assert.deepEqual(nextAffectionStage(63), { label: "Pasión", missing: 9 });
  assert.equal(nextAffectionStage(100), null);
});

test("sex can happen at every crudeness level; the level only sets how graphic it is", () => {
  const bundle = (rating: string) =>
    ({ campaign: { tone: "classic_fantasy", lethality: "balanced", contentRating: rating } }) as unknown as CampaignBundle;
  for (const rating of ["unfiltered_fade", "standard", "mature_dark", "unfiltered"]) {
    const text = toneInstructions(bundle(rating));
    assert.match(text, /puede ocurrir con cualquier nivel de crudeza/, rating);
    assert.match(text, /NO vuelvas a pedir consentimiento/, rating);
    assert.match(text, /nunca menores/, rating);
  }
  assert.match(toneInstructions(bundle("standard")), /se narra en escena con sensualidad/);
  assert.doesNotMatch(toneInstructions(bundle("standard")), /fundido a negro/);
  assert.match(toneInstructions(bundle("unfiltered_fade")), /fundido a negro/);
  assert.match(toneInstructions(bundle("unfiltered")), /totalmente explícita/);
});
