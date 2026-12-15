import { AIProviderType, AppSettings, RoleModelConfig } from "@/types/game";

export interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LLMCallOptions {
  config: RoleModelConfig;
  settings: AppSettings;
  messages: LLMMessage[];
  jsonMode?: boolean;
  /** Optional JSON Schema for providers with structured output; ignored (with retry) if rejected. */
  jsonSchema?: Record<string, unknown>;
}

// Provider+model pairs that rejected a structured-output schema: skip it next time instead of paying a failed call.
const schemaUnsupported = new Set<string>();
const schemaKey = (config: RoleModelConfig) => `${config.provider}:${config.baseUrl || ""}:${config.model}`;

export interface LLMResponse {
  text: string;
  model: string;
  provider: AIProviderType;
}

export function stripThinkingTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export function extractJsonObject<T = Record<string, unknown>>(raw: string): T | null {
  const cleaned = stripThinkingTags(raw)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function resolveApiKey(provider: AIProviderType, settings: AppSettings): string {
  switch (provider) {
    case "gemini":
      return settings.geminiApiKey || process.env.GEMINI_API_KEY || "";
    case "openrouter":
      return settings.openrouterApiKey || process.env.OPENROUTER_API_KEY || "";
    case "openai_compatible":
      return settings.customApiKey || "";
    case "local_lmstudio":
    case "local_ollama":
      return "local-no-key-needed";
  }
}

function resolveBaseUrl(config: RoleModelConfig): string {
  const raw = (config.baseUrl || "").trim().replace(/\/+$/, "");
  if (raw) return raw;
  switch (config.provider) {
    case "local_lmstudio":
      return "http://localhost:1234/v1";
    case "local_ollama":
      return "http://localhost:11434/v1";
    case "openrouter":
      return "https://openrouter.ai/api/v1";
    case "gemini":
      return "https://generativelanguage.googleapis.com";
    case "openai_compatible":
      return "http://localhost:1234/v1";
  }
}

async function callGemini(options: LLMCallOptions): Promise<LLMResponse> {
  const { config, settings, messages, jsonMode } = options;
  const useSchema = Boolean(jsonMode && options.jsonSchema && !schemaUnsupported.has(schemaKey(config)));
  const apiKey = resolveApiKey("gemini", settings);
  if (!apiKey) {
    throw new Error(
      "Falta la API key de Gemini. Añádela en Ajustes (arriba a la derecha) o cambia el proveedor a LM Studio / Ollama local."
    );
  }

  const baseUrl = resolveBaseUrl(config);
  const model = config.model || "gemini-2.5-flash";
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemParts = messages
    .filter((m) => m.role === "system")
    .map((m) => ({ text: m.content }));

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  if (contents.length === 0) {
    contents.push({ role: "user", parts: [{ text: "Continúa." }] });
  }

  const threshold = settings.geminiSafetyLevel || "BLOCK_NONE";
  const safetySettings = [
    { category: "HARM_CATEGORY_HARASSMENT", threshold },
    { category: "HARM_CATEGORY_HATE_SPEECH", threshold },
    { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold },
    { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold },
  ];

  const body: Record<string, unknown> = {
    contents,
    safetySettings,
    generationConfig: {
      temperature: config.temperature,
      maxOutputTokens: config.maxTokens,
      ...(jsonMode ? { responseMimeType: "application/json" } : {}),
      ...(useSchema ? { responseJsonSchema: options.jsonSchema } : {}),
    },
  };

  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    if (useSchema && res.status === 400) {
      // Older models / endpoints reject responseJsonSchema: remember and retry with plain JSON mode.
      schemaUnsupported.add(schemaKey(config));
      return callGemini({ ...options, jsonSchema: undefined });
    }
    throw new Error(`Error Gemini (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    promptFeedback?: { blockReason?: string };
  };

  const candidate = data.candidates?.[0];
  const text =
    candidate?.content?.parts?.map((p) => p.text || "").join("")?.trim() || "";

  if (!text) {
    const reason =
      data.promptFeedback?.blockReason || candidate?.finishReason || "EMPTY";
    throw new Error(
      `Gemini devolvió respuesta vacía (motivo: ${reason}). Consejo: si estás jugando una escena oscura/adulta, cambia el Narrador en Ajustes a tu modelo local (LM Studio/Ollama) u OpenRouter.`
    );
  }

  return { text: stripThinkingTags(text), model, provider: "gemini" };
}

async function callOpenAICompatible(options: LLMCallOptions): Promise<LLMResponse> {
  const { config, settings, messages, jsonMode } = options;
  const baseUrl = resolveBaseUrl(config);
  const apiKey = resolveApiKey(config.provider, settings);

  if (config.provider === "openrouter" && !apiKey) {
    throw new Error(
      "Falta la API key de OpenRouter. Configúrala en Ajustes o cambia a un modelo local."
    );
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }
  if (config.provider === "openrouter") {
    headers["HTTP-Referer"] = "http://localhost:3000";
    headers["X-Title"] = "Grimoire Solo D&D";
  }

  const payload: Record<string, unknown> = {
    model: config.model || "local-model",
    messages,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
  };

  const useSchema = Boolean(
    jsonMode && options.jsonSchema && config.provider !== "openrouter" && !schemaUnsupported.has(schemaKey(config))
  );
  if (jsonMode && config.provider === "openrouter") {
    payload.response_format = { type: "json_object" };
  } else if (useSchema) {
    // LM Studio and Ollama constrain generation to the schema (grammar sampling): far fewer broken JSONs.
    payload.response_format = {
      type: "json_schema",
      json_schema: { name: "grimoire_output", schema: options.jsonSchema },
    };
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      config.provider === "local_lmstudio" ||
      config.provider === "local_ollama"
    ) {
      throw new Error(
        `No se pudo conectar al servidor local (${baseUrl}). Asegúrate de que ${
          config.provider === "local_lmstudio" ? "LM Studio (Local Server)" : "Ollama"
        } esté encendido y con un modelo cargado. Detalle: ${msg}`
      );
    }
    throw new Error(`Error de red llamando a ${baseUrl}: ${msg}`);
  }

  if (!res.ok) {
    const errText = await res.text();
    if (useSchema && (res.status === 400 || res.status === 422)) {
      schemaUnsupported.add(schemaKey(config));
      return callOpenAICompatible({ ...options, jsonSchema: undefined });
    }
    throw new Error(
      providerErrorText(config.provider, res.status, errText)
    );
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    model?: string;
  };

  const rawText = data.choices?.[0]?.message?.content || "";
  if (!rawText.trim()) {
    throw new Error(`El modelo (${config.model}) devolvió una respuesta vacía.`);
  }

  return {
    text: stripThinkingTags(rawText),
    model: data.model || config.model,
    provider: config.provider,
  };
}

/** The provider's error, with the usual LM Studio mishaps explained in plain Spanish. */
function providerErrorText(provider: string, status: number, errText: string): string {
  if (/no models loaded/i.test(errText)) {
    return "LM Studio está abierto pero no tiene ningún modelo cargado (lo descarga solo tras un rato sin usarse). Cárgalo en LM Studio, o con «lms load» en una terminal, y vuelve a enviar tu acción.";
  }
  if (/invalid model identifier|model_not_found/i.test(errText) && /lmstudio/i.test(provider)) {
    return "LM Studio no sabe qué modelo usar: hay varios cargados o ninguno con ese nombre. Deja un solo modelo cargado o elige uno en Ajustes.";
  }
  return `Error del proveedor ${provider} (${status}): ${errText.slice(0, 300)}`;
}

export async function callLLM(options: LLMCallOptions): Promise<LLMResponse> {
  if (options.config.provider === "gemini") {
    return callGemini(options);
  }
  return callOpenAICompatible(options);
}

async function callGeminiStream(
  options: LLMCallOptions,
  onToken: (delta: string) => void
): Promise<LLMResponse> {
  const { config, settings, messages } = options;
  const apiKey = resolveApiKey("gemini", settings);
  if (!apiKey) {
    throw new Error(
      "Falta la API key de Gemini. Añádela en Ajustes o cambia el proveedor a LM Studio / Ollama local."
    );
  }

  const baseUrl = resolveBaseUrl(config);
  const model = config.model || "gemini-2.5-flash";
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const systemParts = messages
    .filter((m) => m.role === "system")
    .map((m) => ({ text: m.content }));
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  if (contents.length === 0) {
    contents.push({ role: "user", parts: [{ text: "Continúa." }] });
  }

  const threshold = settings.geminiSafetyLevel || "BLOCK_NONE";
  const body: Record<string, unknown> = {
    contents,
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold },
    ],
    generationConfig: {
      temperature: config.temperature,
      maxOutputTokens: config.maxTokens,
    },
  };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Error Gemini Stream (${res.status}): ${errText.slice(0, 300)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const chunk =
          parsed.candidates?.[0]?.content?.parts
            ?.map((p) => p.text || "")
            .join("") || "";
        if (chunk) {
          fullText += chunk;
          onToken(chunk);
        }
      } catch {
        // ignore partial json chunk
      }
    }
  }

  const clean = stripThinkingTags(fullText);
  if (!clean) {
    throw new Error(
      "Gemini devolvió respuesta vacía en streaming. Si es una escena muy oscura, prueba con tu modelo local en Ajustes."
    );
  }
  return { text: clean, model, provider: "gemini" };
}

async function callOpenAICompatibleStream(
  options: LLMCallOptions,
  onToken: (delta: string) => void
): Promise<LLMResponse> {
  const { config, settings, messages } = options;
  const baseUrl = resolveBaseUrl(config);
  const apiKey = resolveApiKey(config.provider, settings);

  if (config.provider === "openrouter" && !apiKey) {
    throw new Error("Falta la API key de OpenRouter en Ajustes.");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  if (config.provider === "openrouter") {
    headers["HTTP-Referer"] = "http://localhost:3000";
    headers["X-Title"] = "Grimoire Solo D&D";
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: config.model || "local-model",
        messages,
        temperature: config.temperature,
        max_tokens: config.maxTokens,
        stream: true,
      }),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`No se pudo conectar a ${baseUrl}: ${msg}`);
  }

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      providerErrorText(config.provider, res.status, errText)
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let resolvedModel = config.model;
  let insideThink = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          model?: string;
          choices?: Array<{ delta?: { content?: string } }>;
        };
        if (parsed.model) resolvedModel = parsed.model;
        const chunk = parsed.choices?.[0]?.delta?.content || "";
        if (!chunk) continue;
        fullText += chunk;
        // Suppress streaming <think> reasoning tags to the player
        if (chunk.includes("<think>")) insideThink = true;
        if (!insideThink) {
          onToken(chunk);
        }
        if (chunk.includes("</think>")) insideThink = false;
      } catch {
        // ignore partial chunk
      }
    }
  }

  const clean = stripThinkingTags(fullText);
  if (!clean) {
    throw new Error(`El modelo (${config.model}) devolvió respuesta vacía.`);
  }
  return { text: clean, model: resolvedModel, provider: config.provider };
}

export async function callLLMStream(
  options: LLMCallOptions,
  onToken: (delta: string) => void
): Promise<LLMResponse> {
  if (options.config.provider === "gemini") {
    return callGeminiStream(options, onToken);
  }
  return callOpenAICompatibleStream(options, onToken);
}

export async function detectModels(params: {
  provider: AIProviderType;
  baseUrl?: string;
  apiKey?: string;
}): Promise<string[]> {
  if (params.provider === "gemini") {
    return [
      "gemini-2.5-flash",
      "gemini-2.5-pro",
      "gemini-2.0-flash",
      "gemini-1.5-pro",
    ];
  }

  if (params.provider === "openrouter") {
    return [
      "deepseek/deepseek-chat-v3-0324",
      "mistralai/mistral-small-3.1-24b-instruct",
      "mistralai/mistral-nemo",
      "qwen/qwen-2.5-72b-instruct",
      "google/gemini-2.5-flash",
      "meta-llama/llama-3.3-70b-instruct",
    ];
  }

  const base = (
    params.baseUrl ||
    (params.provider === "local_ollama"
      ? "http://localhost:11434/v1"
      : "http://localhost:1234/v1")
  ).replace(/\/+$/, "");

  const headers: Record<string, string> = {};
  if (params.apiKey) headers["Authorization"] = `Bearer ${params.apiKey}`;

  // Try OpenAI-compatible /models first (works in LM Studio and Ollama v0.1.24+)
  try {
    const res = await fetch(`${base}/models`, { headers });
    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ id: string }> };
      if (json.data?.length) {
        return json.data.map((m) => m.id);
      }
    }
  } catch {
    // try ollama native fallback below
  }

  if (params.provider === "local_ollama") {
    const ollamaRoot = base.replace(/\/v1$/, "");
    const res = await fetch(`${ollamaRoot}/api/tags`);
    if (res.ok) {
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      return (json.models || []).map((m) => m.name);
    }
  }

  throw new Error(`No se encontraron modelos activos en ${base}.`);
}
