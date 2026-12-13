"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { AIProviderType, AppSettings, RoleModelConfig } from "@/types/game";
import { LibraryManager } from "./LibraryManager";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (settings: AppSettings) => void;
}

const PROVIDER_LABELS: Record<AIProviderType, { name: string; defaultUrl: string; hint: string }> = {
  local_lmstudio: {
    name: "LM Studio (Local GPU)",
    defaultUrl: "http://localhost:1234/v1",
    hint: "Ideal para tu RX 9070 XT en Windows (backend Vulkan/ROCm). Sin censura y coste 0 €.",
  },
  local_ollama: {
    name: "Ollama (Local GPU)",
    defaultUrl: "http://localhost:11434/v1",
    hint: "Servidor local ligero en localhost:11434. Sin censura y coste 0 €.",
  },
  gemini: {
    name: "Google Gemini API",
    defaultUrl: "https://generativelanguage.googleapis.com",
    hint: "Muy rápido y barato (Flash es ideal para el Árbitro JSON). Requiere API key de AI Studio.",
  },
  openrouter: {
    name: "OpenRouter (DeepSeek / Mistral / Qwen)",
    defaultUrl: "https://openrouter.ai/api/v1",
    hint: "Acceso a modelos open-weights potentes en la nube con poca censura narrativa.",
  },
  openai_compatible: {
    name: "API Compatible OpenAI (Personalizada)",
    defaultUrl: "http://localhost:8000/v1",
    hint: "KoboldCpp, vLLM, TabbyAPI o cualquier servidor /v1/chat/completions.",
  },
};

export function SettingsModal({ open, onClose, onSaved }: SettingsModalProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detectedModels, setDetectedModels] = useState<Record<"referee" | "narrator", string[]>>({
    referee: [],
    narrator: [],
  });
  const [testingRole, setTestingRole] = useState<"referee" | "narrator" | null>(null);
  const [detectingRole, setDetectingRole] = useState<"referee" | "narrator" | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    setErrorMsg(null);
    fetch("/api/settings")
      .then((r) => r.json())
      .then((data) => {
        if (data.settings) setSettings(data.settings);
      })
      .catch(() => setErrorMsg("No se pudieron cargar los ajustes."));
  }, [open]);

  if (!open) return null;

  const updateRole = (
    role: "referee" | "narrator",
    patch: Partial<RoleModelConfig>
  ) => {
    if (!settings) return;
    const nextRole = { ...settings[role], ...patch };
    if (patch.provider) {
      nextRole.baseUrl = PROVIDER_LABELS[patch.provider].defaultUrl;
      if (patch.provider === "gemini") {
        nextRole.model = role === "referee" ? "gemini-2.5-flash" : "gemini-2.5-pro";
      } else if (patch.provider === "openrouter") {
        nextRole.model =
          role === "referee"
            ? "deepseek/deepseek-chat-v3-0324"
            : "mistralai/mistral-small-3.1-24b-instruct";
      } else {
        nextRole.model = "local-model";
      }
    }
    setSettings({ ...settings, [role]: nextRole });
  };

  const applyPreset = (preset: "local_lmstudio" | "local_ollama" | "hybrid_rx9070" | "openrouter" | "gemini") => {
    if (!settings) return;
    if (preset === "local_lmstudio") {
      setSettings({
        ...settings,
        sameModelForBoth: true,
        narrator: {
          provider: "local_lmstudio",
          baseUrl: "http://localhost:1234/v1",
          model: settings.narrator.provider === "local_lmstudio" ? settings.narrator.model : "local-model",
          temperature: 0.85,
          maxTokens: 1600,
        },
        referee: {
          provider: "local_lmstudio",
          baseUrl: "http://localhost:1234/v1",
          model: settings.narrator.provider === "local_lmstudio" ? settings.narrator.model : "local-model",
          temperature: 0.2,
          maxTokens: 1000,
        },
      });
    } else if (preset === "local_ollama") {
      setSettings({
        ...settings,
        sameModelForBoth: true,
        narrator: {
          provider: "local_ollama",
          baseUrl: "http://localhost:11434/v1",
          model: "mistral-small3.1",
          temperature: 0.85,
          maxTokens: 1600,
        },
        referee: {
          provider: "local_ollama",
          baseUrl: "http://localhost:11434/v1",
          model: "mistral-small3.1",
          temperature: 0.2,
          maxTokens: 1000,
        },
      });
    } else if (preset === "hybrid_rx9070") {
      setSettings({
        ...settings,
        sameModelForBoth: false,
        referee: {
          provider: "gemini",
          baseUrl: "https://generativelanguage.googleapis.com",
          model: "gemini-2.5-flash",
          temperature: 0.2,
          maxTokens: 1200,
        },
        narrator: {
          provider: "local_lmstudio",
          baseUrl: "http://localhost:1234/v1",
          model: "local-model",
          temperature: 0.85,
          maxTokens: 1600,
        },
      });
    } else if (preset === "openrouter") {
      setSettings({
        ...settings,
        sameModelForBoth: false,
        referee: {
          provider: "openrouter",
          baseUrl: "https://openrouter.ai/api/v1",
          model: "deepseek/deepseek-chat-v3-0324",
          temperature: 0.2,
          maxTokens: 1200,
        },
        narrator: {
          provider: "openrouter",
          baseUrl: "https://openrouter.ai/api/v1",
          model: "mistralai/mistral-small-3.1-24b-instruct",
          temperature: 0.85,
          maxTokens: 1600,
        },
      });
    } else {
      setSettings({
        ...settings,
        sameModelForBoth: false,
        referee: {
          provider: "gemini",
          baseUrl: "https://generativelanguage.googleapis.com",
          model: "gemini-2.5-flash",
          temperature: 0.2,
          maxTokens: 1200,
        },
        narrator: {
          provider: "gemini",
          baseUrl: "https://generativelanguage.googleapis.com",
          model: "gemini-2.5-pro",
          temperature: 0.85,
          maxTokens: 1800,
        },
      });
    }
    setStatusMsg("Perfil cargado. Pulsa 'Guardar ajustes' para aplicarlo.");
  };

  const handleDetect = async (role: "referee" | "narrator") => {
    if (!settings) return;
    setDetectingRole(role);
    setErrorMsg(null);
    try {
      const cfg = settings[role];
      const res = await fetch("/api/settings/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "detect",
          provider: cfg.provider,
          baseUrl: cfg.baseUrl,
          apiKey:
            cfg.provider === "openrouter"
              ? settings.openrouterApiKey
              : settings.customApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se detectaron modelos");
      const models: string[] = data.models || [];
      setDetectedModels((prev) => ({ ...prev, [role]: models }));
      if (models.length > 0) {
        updateRole(role, { model: models[0] });
        setStatusMsg(`Detectados ${models.length} modelo(s) en ${PROVIDER_LABELS[cfg.provider].name}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error detectando modelos");
    } finally {
      setDetectingRole(null);
    }
  };

  const handleTest = async (role: "referee" | "narrator") => {
    if (!settings) return;
    setTestingRole(role);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const cfg = settings[role];
      const res = await fetch("/api/settings/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test",
          provider: cfg.provider,
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          settingsOverride: settings,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falló la prueba");
      setStatusMsg(
        `Conexión OK (${data.latencyMs} ms) con ${data.model}: "${data.reply}"`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error probando conexión");
    } finally {
      setTestingRole(null);
    }
  };

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error guardando");
      setSettings(data.settings);
      onSaved?.(data.settings);
      setStatusMsg("Ajustes guardados en tu base de datos local.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error guardando");
    } finally {
      setSaving(false);
    }
  };

  const renderRoleCard = (
    role: "referee" | "narrator",
    title: string,
    subtitle: string
  ) => {
    if (!settings) return null;
    const cfg = settings[role];
    const options = detectedModels[role];
    return (
      <div className="rounded-xl border border-amber-500/20 bg-[#14111c] p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-amber-300">
              {title}
            </h3>
            <p className="text-xs text-stone-400">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => handleTest(role)}
            disabled={testingRole === role}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
          >
            {testingRole === role ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            Probar
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-stone-400">Proveedor</label>
            <select
              value={cfg.provider}
              onChange={(e) =>
                updateRole(role, { provider: e.target.value as AIProviderType })
              }
              className="w-full rounded-lg border border-stone-700 bg-[#0d0b12] px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
            >
              {(Object.keys(PROVIDER_LABELS) as AIProviderType[]).map((k) => (
                <option key={k} value={k}>
                  {PROVIDER_LABELS[k].name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-xs text-stone-400">
              <span>Modelo</span>
              <button
                type="button"
                onClick={() => handleDetect(role)}
                disabled={detectingRole === role}
                className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3 w-3 ${detectingRole === role ? "animate-spin" : ""}`}
                />
                Detectar
              </button>
            </label>
            {options.length > 0 ? (
              <select
                value={cfg.model}
                onChange={(e) => updateRole(role, { model: e.target.value })}
                className="w-full rounded-lg border border-stone-700 bg-[#0d0b12] px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
              >
                {options.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={cfg.model}
                onChange={(e) => updateRole(role, { model: e.target.value })}
                placeholder="Ej: mistral-small-24b o gemini-2.5-flash"
                className="w-full rounded-lg border border-stone-700 bg-[#0d0b12] px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
              />
            )}
          </div>
        </div>

        <p className="text-[11px] text-stone-400">
          {PROVIDER_LABELS[cfg.provider].hint}
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs text-stone-400">Endpoint / URL Base</label>
            <input
              type="text"
              value={cfg.baseUrl}
              onChange={(e) => updateRole(role, { baseUrl: e.target.value })}
              className="w-full rounded-lg border border-stone-700 bg-[#0d0b12] px-3 py-1.5 font-mono text-xs text-stone-200 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-stone-400">
              Creatividad ({cfg.temperature.toFixed(2)})
            </label>
            <input
              type="range"
              min={0}
              max={1.3}
              step={0.05}
              value={cfg.temperature}
              onChange={(e) =>
                updateRole(role, { temperature: parseFloat(e.target.value) })
              }
              className="mt-1.5 w-full accent-amber-400"
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="gilded-panel max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6">
        <div className="mb-5 flex items-center justify-between border-b border-amber-500/20 pb-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-amber-200">
                Cerebro IA y Proveedores
              </h2>
              <p className="text-xs text-stone-400">
                Combina tu GPU local (LM Studio / Ollama) con Gemini u OpenRouter.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!settings ? (
          <div className="flex items-center justify-center py-12 text-stone-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando ajustes...
          </div>
        ) : (
          <div className="space-y-5">
            {/* Quick Presets */}
            <div>
              <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-stone-400">
                Perfiles rápidos
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyPreset("hybrid_rx9070")}
                  className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                >
                  Híbrido RX 9070 XT (Gemini Reglas + LM Studio Narrador)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("local_lmstudio")}
                  className="rounded-lg border border-stone-700 bg-stone-800/80 px-3 py-1.5 text-xs text-stone-200 hover:border-amber-500/40 cursor-pointer"
                >
                  100% Local (LM Studio)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("local_ollama")}
                  className="rounded-lg border border-stone-700 bg-stone-800/80 px-3 py-1.5 text-xs text-stone-200 hover:border-amber-500/40 cursor-pointer"
                >
                  100% Local (Ollama)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("openrouter")}
                  className="rounded-lg border border-stone-700 bg-stone-800/80 px-3 py-1.5 text-xs text-stone-200 hover:border-amber-500/40 cursor-pointer"
                >
                  OpenRouter (DeepSeek + Mistral)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("gemini")}
                  className="rounded-lg border border-stone-700 bg-stone-800/80 px-3 py-1.5 text-xs text-stone-200 hover:border-amber-500/40 cursor-pointer"
                >
                  100% Gemini API
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-stone-800 bg-[#0f0d15] px-3.5 py-2.5 text-sm text-stone-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.sameModelForBoth}
                onChange={(e) =>
                  setSettings({ ...settings, sameModelForBoth: e.target.checked })
                }
                className="h-4 w-4 accent-amber-400"
              />
              <span>
                Usar el <strong>mismo modelo</strong> para Narrador y Árbitro (desactívalo para modo híbrido)
              </span>
            </label>

            {renderRoleCard(
              "narrator",
              "Narrador / Dungeon Master",
              "Escribe la historia, da voz a los PNJs y mantiene el tono oscuro/épico. Aquí brilla tu modelo local sin censura."
            )}

            {!settings.sameModelForBoth &&
              renderRoleCard(
                "referee",
                "Árbitro de Reglas y Estado (JSON)",
                "Evalúa tiradas 5e, combate, inventario y actualiza el Códice. Gemini Flash o DeepSeek son ideales aquí."
              )}

            {/* API Keys & Style */}
            <div className="rounded-xl border border-stone-800 bg-[#110f18] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                <KeyRound className="h-4 w-4" /> Claves API (guardadas solo en tu SQLite local)
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-stone-400">
                    Google Gemini API Key (aistudio.google.com)
                  </label>
                  <input
                    type="password"
                    value={settings.geminiApiKey}
                    onChange={(e) =>
                      setSettings({ ...settings, geminiApiKey: e.target.value })
                    }
                    placeholder="AIza..."
                    className="w-full rounded-lg border border-stone-700 bg-[#0b0a0f] px-3 py-2 font-mono text-xs text-stone-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-stone-400">
                    OpenRouter API Key (opcional)
                  </label>
                  <input
                    type="password"
                    value={settings.openrouterApiKey}
                    onChange={(e) =>
                      setSettings({ ...settings, openrouterApiKey: e.target.value })
                    }
                    placeholder="sk-or-v1-..."
                    className="w-full rounded-lg border border-stone-700 bg-[#0b0a0f] px-3 py-2 font-mono text-xs text-stone-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 pt-1 sm:grid-cols-3">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs text-stone-400">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                    Filtro Gemini API
                  </label>
                  <select
                    value={settings.geminiSafetyLevel}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        geminiSafetyLevel: e.target.value as AppSettings["geminiSafetyLevel"],
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-[#0b0a0f] px-3 py-2 text-xs text-stone-200"
                  >
                    <option value="BLOCK_NONE">Mínimo (BLOCK_NONE)</option>
                    <option value="BLOCK_ONLY_HIGH">Solo alto</option>
                    <option value="BLOCK_MEDIUM_AND_ABOVE">Estándar</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs text-stone-400">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    Prosa del DM
                  </label>
                  <select
                    value={settings.narratorStyle}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        narratorStyle: e.target.value as AppSettings["narratorStyle"],
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-[#0b0a0f] px-3 py-2 text-xs text-stone-200"
                  >
                    <option value="concise">Ágil (1–2 párrafos)</option>
                    <option value="balanced">Equilibrado (2–3 párrafos)</option>
                    <option value="literary">Literario (3–4 párrafos)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-stone-400">
                    Idioma / Language (DM + UI)
                  </label>
                  <select
                    value={settings.uiLanguage || "es"}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        uiLanguage: e.target.value as "es" | "en",
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-[#0b0a0f] px-3 py-2 text-xs text-stone-200"
                  >
                    <option value="es">Español (ES)</option>
                    <option value="en">English (EN)</option>
                  </select>
                </div>
              </div>
            </div>

            <LibraryManager />

            {statusMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{statusMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-amber-500/15 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-4 py-2 text-sm text-stone-300 hover:bg-stone-800 cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 px-5 py-2 text-sm font-semibold text-stone-950 shadow-lg hover:from-amber-500 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar ajustes
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
