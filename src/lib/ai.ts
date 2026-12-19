import { AISettings, DEFAULT_AI_SETTINGS } from '../types';

const STORAGE_KEY = 'vibekit_ai_settings_v1';

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_AI_SETTINGS;
    return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}

export function saveAISettings(settings: AISettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function isRemoteAIEnabled(settings: AISettings): boolean {
  if (settings.provider === 'local') return false;
  if (settings.provider === 'ollama') return Boolean(settings.model);
  return Boolean(settings.apiKey.trim());
}

export interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  imageBase64?: string;
  imageMime?: string;
}

export async function callLLM(
  settings: AISettings,
  params: {
    systemPrompt?: string;
    messages: ChatMessageInput[];
    temperature?: number;
    jsonMode?: boolean;
    imageBase64?: string;
    imageMime?: string;
  }
): Promise<string> {
  const resp = await fetch('/api/llm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: settings.provider,
      apiKey: settings.apiKey,
      model: settings.model,
      baseUrl: settings.baseUrl || undefined,
      systemPrompt: params.systemPrompt,
      messages: params.messages,
      temperature: params.temperature ?? 0.3,
      jsonMode: params.jsonMode ?? false,
      imageBase64: params.imageBase64,
      imageMime: params.imageMime,
    }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || `LLM call failed with HTTP ${resp.status}`);
  }
  return data.text || '';
}

export function extractJSON<T>(raw: string): T {
  const trimmed = raw.trim();
  // Strip ```json ... ``` fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    const startArr = candidate.indexOf('[');
    const endArr = candidate.lastIndexOf(']');
    if (startObj !== -1 && endObj > startObj && (startArr === -1 || startObj < startArr)) {
      return JSON.parse(candidate.slice(startObj, endObj + 1)) as T;
    }
    if (startArr !== -1 && endArr > startArr) {
      return JSON.parse(candidate.slice(startArr, endArr + 1)) as T;
    }
    throw new Error('Could not parse JSON from AI response');
  }
}

export function fileToBase64(file: File): Promise<{ base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve({
        base64: commaIdx >= 0 ? result.slice(commaIdx + 1) : result,
        mime: file.type || 'image/png',
      });
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}
