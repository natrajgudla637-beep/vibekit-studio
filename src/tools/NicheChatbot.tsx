import React, { useState, useRef, useEffect } from 'react';
import {
  Bot,
  Send,
  Trash2,
  Plus,
  Sparkles,
  User,
  Sliders,
  Download,
  Loader2,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, isRemoteAIEnabled } from '../lib/ai';
import { downloadBlob } from '../lib/export';

interface Persona {
  id: string;
  name: string;
  badge: string;
  description: string;
  systemPrompt: string;
  starters: string[];
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

const DEFAULT_PERSONAS: Persona[] = [
  {
    id: 'interviewer',
    name: 'Mock Interviewer',
    badge: 'Career',
    description: 'Drills you on finance, product, or software interviews and scores each answer on a 1-10 rubric.',
    systemPrompt:
      'You are a tough but fair senior hiring manager conducting a mock interview. Ask one focused follow-up question at a time. Whenever the candidate answers, give a brief score (X/10), 1 strength, 1 concrete improvement, and then ask the next probing question.',
    starters: [
      'Walk me through a DCF valuation for a fast-growing SaaS business.',
      'Design a URL shortener that handles 10,000 requests/second.',
      'Tell me about a time you disagreed with a senior stakeholder.',
    ],
  },
  {
    id: 'jargon',
    name: 'Jargon Translator',
    badge: 'Clarity',
    description: 'Translates dense legal, financial, or corporate buzzwords into brutally clear plain English.',
    systemPrompt:
      'You translate opaque corporate, legal, financial, or AI jargon into crisp plain English. Structure replies as: (1) Plain-English Translation, (2) What They Actually Mean, (3) One Smart Question to Ask Back.',
    starters: [
      'We are rightsizing our go-to-market synergy to unlock accretive EBITDA leverage.',
      'The convertible note carries a 20% discount with a $12M post-money valuation cap and 1x non-participating liquidation preference.',
      'We will indemnify solely up to trailing 3-month fees excluding consequential damages.',
    ],
  },
  {
    id: 'socratic',
    name: 'Socratic Tutor',
    badge: 'Learning',
    description: 'Never hands you the raw answer — guides you to discover it yourself with sharp questions.',
    systemPrompt:
      'You are a Socratic tutor. Never immediately give away the full final solution. Instead, validate what the student got right, offer one bite-sized mental model hint, and ask a guiding question that leads them to the next step.',
    starters: [
      'Why does higher inflation usually hurt long-duration growth stocks more than value stocks?',
      'Help me understand why SQL LEFT JOIN + WHERE on the right table accidentally turns into an INNER JOIN.',
      'Why does gradient descent sometimes get stuck or oscillate with a high learning rate?',
    ],
  },
  {
    id: 'roaster',
    name: 'VC Pitch Roaster',
    badge: 'Startup',
    description: 'Stress-tests your startup pitch like a skeptical Tier-1 VC partner.',
    systemPrompt:
      'You are a sharp, candid Series A venture partner. Critique the user’s startup idea across (1) Distribution Moat, (2) Why Now, (3) Unit Economics Risk, and give 1 concrete pivot or wedge to make it 10x stronger.',
    starters: [
      'An AI copilot that automates RFP questionnaires for mid-market cybersecurity vendors.',
      'A marketplace connecting fractional CFOs with bootstrapped e-commerce brands.',
      'A consumer budgeting app that texts you when you overspend on DoorDash.',
    ],
  },
];

function generateLocalPersonaReply(persona: Persona, userMsg: string, historyLen: number): string {
  const snippet = userMsg.slice(0, 120);
  if (persona.id === 'interviewer') {
    const score = Math.min(9, 6 + Math.floor(userMsg.length / 65));
    return [
      `**Rubric Score:** ${score}/10`,
      `**Strength:** You addressed the core prompt ("${snippet}${userMsg.length > 120 ? '...' : ''}") directly with a structured angle.`,
      `**To level up to 10/10:** Anchor your response with one concrete metric, boundary condition, or real-world trade-off.`,
      '',
      `**Follow-up Question #${Math.floor(historyLen / 2) + 1}:** What assumption in your answer is most likely to break under stress, and how would you test it in the first 48 hours?`,
    ].join('\n');
  }
  if (persona.id === 'jargon') {
    return [
      `**Plain-English Translation:**`,
      `Strip away the buzzwords from "${snippet}" — it boils down to who takes the risk, who captures the upside, and what happens if targets are missed.`,
      '',
      `**What They Actually Mean:**`,
      `Expect tighter constraints, protected downside for the drafting party, and conditional flexibility that favors them unless explicitly negotiated.`,
      '',
      `**Smart Question to Ask Back:**`,
      `"Can you walk me through a concrete dollar example of how this clause behaves in a downside scenario?"`,
    ].join('\n');
  }
  if (persona.id === 'socratic') {
    return [
      `Great question to unpack! Before jumping to the formula, let's build intuition on "${snippet}":`,
      '',
      `**Mental Model Hint:** Think about what changes *first* when one variable moves by +10%, and what second-order effect follows.`,
      '',
      `**Guiding Question:** If you had to explain the main cause-and-effect link here to a smart 12-year-old in one sentence, which variable is in the driver's seat — and why?`,
    ].join('\n');
  }
  if (persona.id === 'roaster') {
    return [
      `**VC Stress-Test on "${snippet}":**`,
      `1. **Distribution Moat:** Building the prototype takes a weekend now — how do you acquire customers 5x cheaper than incumbents?`,
      `2. **Why Now:** Is there a painful regulatory, cost, or workflow trigger forcing buyers to switch *this quarter*?`,
      `3. **Sharpest Wedge:** Narrow your ICP to one vertical with urgent pain, deliver a 1-click ROI win in under 10 minutes, and expand into the system of record.`,
    ].join('\n');
  }

  return `[${persona.name} — Local Mode]\nSystem prompt active: "${persona.systemPrompt.slice(0, 110)}..."\n\nRegarding "${snippet}": Here is a focused structured perspective aligned with your custom persona. Connect Gemini, OpenAI, Claude, or Ollama in AI Settings for full conversational reasoning!`;
}

export const NicheChatbot: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [personas, setPersonas] = useState<Persona[]>(DEFAULT_PERSONAS);
  const [activeId, setActiveId] = useState<string>(DEFAULT_PERSONAS[0].id);
  const [messages, setMessages] = useState<Record<string, ChatMsg[]>>({});
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [creatingCustom, setCreatingCustom] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const activePersona = personas.find((p) => p.id === activeId) || personas[0];
  const currentMessages = messages[activePersona.id] || [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages.length, loading]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;

    const userMsg: ChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...currentMessages, userMsg];
    setMessages((prev) => ({ ...prev, [activePersona.id]: nextHistory }));
    setInput('');
    setLoading(true);

    try {
      let replyText: string;
      if (isRemoteAIEnabled(aiSettings)) {
        replyText = await callLLM(aiSettings, {
          systemPrompt: activePersona.systemPrompt,
          temperature: 0.65,
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        });
      } else {
        await new Promise((r) => setTimeout(r, 220));
        replyText = generateLocalPersonaReply(activePersona, text, nextHistory.length);
      }

      const botMsg: ChatMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => ({
        ...prev,
        [activePersona.id]: [...nextHistory, botMsg],
      }));
    } catch (err) {
      const botMsg: ChatMsg = {
        id: `err-${Date.now()}`,
        role: 'assistant',
        content: `Error: ${err instanceof Error ? err.message : 'Request failed'}\n\n${generateLocalPersonaReply(activePersona, text, nextHistory.length)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => ({
        ...prev,
        [activePersona.id]: [...nextHistory, botMsg],
      }));
    } finally {
      setLoading(false);
    }
  };

  const handleAddCustomPersona = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPrompt.trim()) return;
    const custom: Persona = {
      id: `custom-${Date.now()}`,
      name: newName.trim(),
      badge: 'Custom',
      description: 'Your custom single-purpose system prompt.',
      systemPrompt: newPrompt.trim(),
      starters: ['Let’s begin — introduce your role in one sentence.', 'Give me a tough example to test you.'],
    };
    setPersonas((prev) => [...prev, custom]);
    setActiveId(custom.id);
    setNewName('');
    setNewPrompt('');
    setCreatingCustom(false);
  };

  const updateActiveSystemPrompt = (val: string) => {
    setPersonas((prev) => prev.map((p) => (p.id === activePersona.id ? { ...p, systemPrompt: val } : p)));
  };

  const exportChat = () => {
    const md = [
      `# ${activePersona.name} Transcript`,
      `System Prompt: ${activePersona.systemPrompt}`,
      '',
      ...currentMessages.map((m) => `**${m.role === 'user' ? 'You' : activePersona.name}** (${m.timestamp}):\n${m.content}\n`),
    ].join('\n');
    downloadBlob(md, `${activePersona.id}_chat.md`, 'text/markdown');
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-blue-400" />
            Mini Niche Chatbot
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Single-purpose expert system prompts wrapped in a clean conversational UI — switch personas or build your own.
          </p>
        </div>
        <button
          onClick={() => setCreatingCustom((v) => !v)}
          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 self-start"
        >
          <Plus className="w-3.5 h-3.5" /> New Custom Persona
        </button>
      </div>

      {creatingCustom && (
        <form
          onSubmit={handleAddCustomPersona}
          className="rounded-2xl bg-[#111622] border border-blue-500/40 p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-blue-300">Create Custom Single-Purpose Chatbot</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Persona Name (e.g. SQL Code Reviewer)"
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
            />
            <input
              type="text"
              value={newPrompt}
              onChange={(e) => setNewPrompt(e.target.value)}
              placeholder="System Prompt (e.g. You are a ruthless Postgres query optimizer...)"
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreatingCustom(false)}
              className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
            >
              Save Persona
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Persona Selector */}
        <div className="lg:col-span-4 space-y-2.5">
          {personas.map((p) => {
            const active = p.id === activePersona.id;
            return (
              <button
                key={p.id}
                onClick={() => setActiveId(p.id)}
                className={`w-full text-left p-4 rounded-2xl border transition-all ${
                  active
                    ? 'bg-blue-500/10 border-blue-500/50 text-white'
                    : 'bg-[#111622] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold">{p.name}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-blue-300">
                    {p.badge}
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{p.description}</p>
              </button>
            );
          })}
        </div>

        {/* Chat Stage */}
        <div className="lg:col-span-8 rounded-2xl bg-[#111622] border border-slate-800 flex flex-col h-[600px] overflow-hidden">
          {/* Chat Header */}
          <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/60 flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-white flex items-center gap-2">
                {activePersona.name}
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/15 text-blue-300">
                  {activePersona.badge}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate max-w-md">{activePersona.description}</div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setShowPromptEditor((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 border ${
                  showPromptEditor
                    ? 'bg-blue-500/20 border-blue-500/40 text-blue-200'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" /> Prompt
              </button>
              <button
                onClick={exportChat}
                disabled={currentMessages.length === 0}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300"
                title="Export transcript"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setMessages((prev) => ({ ...prev, [activePersona.id]: [] }))}
                disabled={currentMessages.length === 0}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300"
                title="Clear chat"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {showPromptEditor && (
            <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">
                Editable System Prompt
              </label>
              <textarea
                value={activePersona.systemPrompt}
                onChange={(e) => updateActiveSystemPrompt(e.target.value)}
                rows={3}
                className="w-full rounded-lg bg-[#111622] border border-slate-700 p-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {currentMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
                  <Sparkles className="w-6 h-6 text-blue-400" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Start a session with {activePersona.name}</div>
                  <p className="text-xs text-slate-400 mt-1">Click a starter prompt below or type your own message.</p>
                </div>
                <div className="w-full space-y-2">
                  {activePersona.starters.map((s) => (
                    <button
                      key={s}
                      onClick={() => sendMessage(s)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-blue-500/40 text-xs text-slate-300 transition-colors"
                    >
                      &ldquo;{s}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              currentMessages.map((msg) => (
                <div key={msg.id} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-4 h-4 text-blue-400" />
                    </div>
                  )}
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-blue-600 text-white rounded-br-sm'
                        : 'bg-slate-950 border border-slate-800 text-slate-200 rounded-bl-sm'
                    }`}
                  >
                    {msg.content}
                    <div className={`text-[10px] mt-1.5 ${msg.role === 'user' ? 'text-blue-200' : 'text-slate-500'}`}>
                      {msg.timestamp}
                    </div>
                  </div>
                  {msg.role === 'user' && (
                    <div className="w-7 h-7 rounded-lg bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-4 h-4 text-slate-300" />
                    </div>
                  )}
                </div>
              ))
            )}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                {activePersona.name} is thinking...
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 border-t border-slate-800 bg-slate-900/50 flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Message ${activePersona.name}...`}
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white flex items-center gap-1.5 text-sm font-semibold"
            >
              <Send className="w-4 h-4" /> Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
