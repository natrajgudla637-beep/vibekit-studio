import React from 'react';
import { ArrowRight, Sparkles, Zap, CheckCircle2, Settings } from 'lucide-react';
import { AISettings, PROVIDER_DEFAULTS, TOOLS, ToolId } from '../types';
import { TOOL_ICONS } from './Sidebar';

interface DashboardHomeProps {
  onSelectTool: (tool: ToolId) => void;
  aiSettings: AISettings;
  onOpenSettings: () => void;
}

const ACCENT_CLASSES: Record<string, { badge: string; icon: string; hover: string }> = {
  emerald: { badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20', icon: 'text-emerald-400 bg-emerald-500/10', hover: 'hover:border-emerald-500/40' },
  cyan: { badge: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20', icon: 'text-cyan-400 bg-cyan-500/10', hover: 'hover:border-cyan-500/40' },
  amber: { badge: 'bg-amber-500/10 text-amber-300 border-amber-500/20', icon: 'text-amber-400 bg-amber-500/10', hover: 'hover:border-amber-500/40' },
  indigo: { badge: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20', icon: 'text-indigo-400 bg-indigo-500/10', hover: 'hover:border-indigo-500/40' },
  violet: { badge: 'bg-violet-500/10 text-violet-300 border-violet-500/20', icon: 'text-violet-400 bg-violet-500/10', hover: 'hover:border-violet-500/40' },
  pink: { badge: 'bg-pink-500/10 text-pink-300 border-pink-500/20', icon: 'text-pink-400 bg-pink-500/10', hover: 'hover:border-pink-500/40' },
  blue: { badge: 'bg-blue-500/10 text-blue-300 border-blue-500/20', icon: 'text-blue-400 bg-blue-500/10', hover: 'hover:border-blue-500/40' },
  teal: { badge: 'bg-teal-500/10 text-teal-300 border-teal-500/20', icon: 'text-teal-400 bg-teal-500/10', hover: 'hover:border-teal-500/40' },
  rose: { badge: 'bg-rose-500/10 text-rose-300 border-rose-500/20', icon: 'text-rose-400 bg-rose-500/10', hover: 'hover:border-rose-500/40' },
};

const CATEGORIES = [
  {
    name: 'Micro-Tools & Finance Utilities',
    subtitle: 'Parse filings, compile SQL & Excel formulas, and audit bank statements.',
  },
  {
    name: 'Content & Productivity',
    subtitle: 'Turn articles, meetings, and lecture notes into posts, action lists, and study decks.',
  },
  {
    name: 'Quick "Just for Fun" Builds',
    subtitle: 'Niche AI personas, live interactive financial/habit widgets, and local image processing.',
  },
] as const;

export const DashboardHome: React.FC<DashboardHomeProps> = ({
  onSelectTool,
  aiSettings,
  onOpenSettings,
}) => {
  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-10">
      {/* Hero Banner */}
      <div className="relative rounded-2xl bg-gradient-to-br from-[#131929] via-[#101522] to-[#0e1420] border border-slate-800/90 p-7 sm:p-9 overflow-hidden">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-16 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/25 text-indigo-300 text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              All 9 Prototypes Built & Ready Locally
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Welcome to VibeKit Studio
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Every single finance utility, content workflow, and interactive prototype is live in one workspace.
              Each tool runs immediately with built-in local engines (real PDF parsing, CSV analysis, Canvas matting,
              live simulators) and upgrades seamlessly with Gemini, OpenAI, Claude, or Ollama.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
            <button
              onClick={onOpenSettings}
              className="px-4 py-2.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-sm font-medium text-white flex items-center justify-center gap-2 transition-colors"
            >
              <Settings className="w-4 h-4 text-indigo-400" />
              <span>Engine: {PROVIDER_DEFAULTS[aiSettings.provider].label.split(' (')[0]}</span>
            </button>
            <div className="flex items-center gap-4 px-4 py-2 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-400">
              <span className="flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" /> 9/9 Active
              </span>
              <span className="flex items-center gap-1.5 text-cyan-400">
                <Zap className="w-3.5 h-3.5" /> 1-Click Samples
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Category Grids */}
      {CATEGORIES.map((cat) => {
        const items = TOOLS.filter((t) => t.category === cat.name);
        return (
          <section key={cat.name} className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-1 border-b border-slate-800/80 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-white">{cat.name}</h2>
                <p className="text-xs text-slate-400 mt-0.5">{cat.subtitle}</p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">{items.length} tools</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {items.map((tool) => {
                const Icon = TOOL_ICONS[tool.id];
                const styles = ACCENT_CLASSES[tool.accent] || ACCENT_CLASSES.indigo;
                return (
                  <button
                    key={tool.id}
                    onClick={() => onSelectTool(tool.id)}
                    className={`group text-left p-5 rounded-2xl bg-[#111622] border border-slate-800/90 ${styles.hover} hover:bg-[#151b2b] transition-all flex flex-col justify-between gap-4 shadow-sm`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${styles.icon}`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${styles.badge}`}>
                          {tool.badge}
                        </span>
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-white group-hover:text-indigo-200 transition-colors">
                          {tool.name}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                          {tool.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-800/70 text-xs font-medium text-slate-400 group-hover:text-white transition-colors">
                      <span>Open tool</span>
                      <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform text-indigo-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
};
