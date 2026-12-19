import React, { useState, useEffect } from 'react';
import { X, Cpu, CheckCircle2, RefreshCw, ShieldCheck, KeyRound } from 'lucide-react';
import { AIProvider, AISettings, PROVIDER_DEFAULTS } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AISettings;
  onSave: (next: AISettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose, settings, onSave }) => {
  const [draft, setDraft] = useState<AISettings>(settings);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [checkingOllama, setCheckingOllama] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings, open]);

  if (!open) return null;

  const handleProviderChange = (provider: AIProvider) => {
    const def = PROVIDER_DEFAULTS[provider];
    setDraft((prev) => ({
      ...prev,
      provider,
      model: def.defaultModel,
      baseUrl: def.defaultBaseUrl || '',
    }));
  };

  const detectOllama = async () => {
    setCheckingOllama(true);
    try {
      const host = draft.baseUrl || 'http://localhost:11434';
      const resp = await fetch(`/api/ollama/models?baseUrl=${encodeURIComponent(host)}`);
      const data = await resp.json();
      if (data.available && Array.isArray(data.models) && data.models.length > 0) {
        setOllamaModels(data.models);
        setDraft((prev) => ({ ...prev, model: data.models[0] }));
      } else {
        setOllamaModels([]);
      }
    } catch {
      setOllamaModels([]);
    } finally {
      setCheckingOllama(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  const providers: AIProvider[] = ['local', 'gemini', 'openai', 'anthropic', 'ollama'];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 w-full max-w-xl rounded-2xl bg-[#111622] border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold text-white">AI Provider Settings</h2>
              <p className="text-xs text-slate-400">
                Every tool works immediately in Smart Local Mode — optionally add an LLM for deep synthesis.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Select Provider
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {providers.map((p) => {
                const active = draft.provider === p;
                return (
                  <button
                    type="button"
                    key={p}
                    onClick={() => handleProviderChange(p)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between ${
                      active
                        ? 'bg-indigo-500/15 border-indigo-500 text-white'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold">{PROVIDER_DEFAULTS[p].label}</div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {PROVIDER_DEFAULTS[p].defaultModel}
                      </div>
                    </div>
                    {active && <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {draft.provider !== 'local' && (
            <div className="space-y-4 pt-2 border-t border-slate-800">
              {draft.provider !== 'ollama' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                    API Key
                  </label>
                  <input
                    type="password"
                    value={draft.apiKey}
                    onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                    placeholder={PROVIDER_DEFAULTS[draft.provider].placeholderKey}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Model</label>
                  <input
                    type="text"
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {(draft.provider === 'ollama' || draft.provider === 'openai') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Base URL</label>
                    <input
                      type="text"
                      value={draft.baseUrl}
                      onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                      placeholder={PROVIDER_DEFAULTS[draft.provider].defaultBaseUrl}
                      className="w-full px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              {draft.provider === 'ollama' && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-xs text-slate-300">
                    {ollamaModels.length > 0
                      ? `Detected: ${ollamaModels.join(', ')}`
                      : 'Check local Ollama server for installed models'}
                  </div>
                  <button
                    type="button"
                    onClick={detectOllama}
                    disabled={checkingOllama}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white flex items-center gap-1.5 shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingOllama ? 'animate-spin' : ''}`} />
                    Detect
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-xs text-emerald-200/90">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Your API key is stored locally in your browser&apos;s <code className="text-emerald-300">localStorage</code> and sent only to your local VibeKit proxy (<code className="text-emerald-300">localhost:3001</code>) to reach your chosen provider.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-500/20"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
