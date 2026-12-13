import assert from "node:assert/strict";
import test from "node:test";
import { formatDirectivesBlock, getPendingDirectives } from "../src/lib/ai/directives";
import { CampaignBundle, ChatMessage } from "../src/types/game";

const msg = (id: string, role: ChatMessage["role"], content: string): ChatMessage => ({
  id,
  campaignId: "c",
  role,
  content,
  createdAt: new Date().toISOString(),
});

test("getPendingDirectives returns only directives written after the last narration", () => {
  const bundle = {
    messages: [
      msg("1", "system", "[DIRECTOR] GANCHO: viejo"),
      msg("2", "assistant", "Narración anterior"),
      msg("3", "system", "⏳ El tiempo pasa: Día 2 — Amanecer"),
      msg("4", "system", "[DIRECTOR] RELOJ COMPLETO: Ritual — el culto invoca"),
      msg("5", "user", "Salgo a la calle"),
    ],
  } as unknown as CampaignBundle;
  assert.deepEqual(getPendingDirectives(bundle), ["RELOJ COMPLETO: Ritual — el culto invoca"]);

  bundle.messages.push(msg("6", "assistant", "Narración nueva"));
  assert.deepEqual(getPendingDirectives(bundle), []);
});

test("formatDirectivesBlock is empty without directives", () => {
  assert.equal(formatDirectivesBlock([]), "");
  assert.ok(formatDirectivesBlock(["GANCHO: x"]).includes("- GANCHO: x"));
});
