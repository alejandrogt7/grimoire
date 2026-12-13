/** Hidden Director directives: pure helpers (no DB) so they can be unit-tested. */
import { CampaignBundle, ChatMessage } from "../../types/game";

export const DIRECTOR_PREFIX = "[DIRECTOR]";

export function isDirectorMessage(m: Pick<ChatMessage, "role" | "content">): boolean {
  return m.role === "system" && m.content.startsWith(DIRECTOR_PREFIX);
}

export function isStoryMessage(m: ChatMessage): boolean {
  return (m.role === "user" || m.role === "assistant") && !m.content.trim().startsWith("/ooc");
}

/**
 * Directives left by the Director since the last narration. They are consumed (no longer returned)
 * as soon as the Narrator writes the next assistant message.
 */
export function getPendingDirectives(bundle: CampaignBundle): string[] {
  let lastAssistant = -1;
  bundle.messages.forEach((m, i) => {
    if (m.role === "assistant") lastAssistant = i;
  });
  return bundle.messages
    .slice(lastAssistant + 1)
    .filter(isDirectorMessage)
    .map((m) => m.content.slice(DIRECTOR_PREFIX.length).trim());
}

export function formatDirectivesBlock(directives: string[]): string {
  if (!directives.length) return "";
  return `=== DIRECTIVAS DEL DIRECTOR (ocultas al jugador; intégralas con naturalidad, sin romper la escena) ===\n${directives
    .map((d) => `- ${d}`)
    .join("\n")}`;
}
