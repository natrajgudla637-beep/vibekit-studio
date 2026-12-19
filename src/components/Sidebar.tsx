import React from 'react';
import {
  FileSpreadsheet,
  Database,
  Receipt,
  Share2,
  ClipboardCheck,
  GraduationCap,
  Bot,
  SlidersHorizontal,
  Image as ImageIcon,
  LayoutGrid,
  Sparkles,
  Settings,
  Menu,
  X,
} from 'lucide-react';
import { AISettings, PROVIDER_DEFAULTS, TOOLS, ToolId } from '../types';

interface SidebarProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  aiSettings: AISettings;
  onOpenSettings: () => void;
  mobileOpen: boolean;
  onToggleMobile: () => void;
}

export const TOOL_ICONS: Record<Exclude<ToolId, 'home'>, React.ComponentType<{ className?: string }>> = {
  'pdf-extractor': FileSpreadsheet,
  'sql-excel-helper': Database,
  'expense-categorizer': Receipt,
  'linkedin-drafter': Share2,
  'meeting-bot': ClipboardCheck,
  'flashcard-quiz': GraduationCap,
  'niche-chatbot': Bot,
  'interactive-simulator': SlidersHorizontal,
  'image-studio': ImageIcon,
};

const CATEGORIES = [
  'Micro-Tools & Finance Utilities',
  'Content & Productivity',
  'Quick "Just for Fun" Builds',
] as const;

export const Sidebar: React.FC<SidebarProps> = ({
  activeTool,
  onSelectTool,
  aiSettings,
  onOpenSettings,
  mobileOpen,
  onToggleMobile,
}) => {
  const providerMeta = PROVIDER_DEFAULTS[aiSettings.provider];
  const isRemote = aiSettings.provider !== 'local' && (aiSettings.provider === 'ollama' || Boolean(aiSettings.apiKey));

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0d1119] border-r border-slate-800/80 w-72 shrink-0 select-none">
      {/* Brand */}
      <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
        <button
          onClick={() => onSelectTool('home')}
          className="flex items-center gap-2.5 text-left group"
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white group-hover:text-indigo-300 transition-colors">
              VibeKit Studio
            </div>
            <div className="text-[11px] text-slate-400">9-in-1 AI Prototype Suite</div>
          </div>
        </button>
        <button
          onClick={onToggleMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Nav */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        <div>
          <button
            onClick={() => {
              onSelectTool('home');
              if (mobileOpen) onToggleMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTool === 'home'
                ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0" />
            <span>Studio Launchpad</span>
            <span className="ml-auto text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
              9
            </span>
          </button>
        </div>

        {CATEGORIES.map((category) => {
          const items = TOOLS.filter((t) => t.category === category);
          return (
            <div key={category}>
              <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {category}
              </div>
              <div className="space-y-0.5">
                {items.map((tool) => {
                  const Icon = TOOL_ICONS[tool.id];
                  const isActive = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      onClick={() => {
                        onSelectTool(tool.id);
                        if (mobileOpen) onToggleMobile();
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all text-left ${
                        isActive
                          ? 'bg-slate-800/90 text-white border border-slate-700/80 shadow-sm'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
                      <span className="truncate">{tool.shortName}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer AI Engine Status */}
      <div className="p-3 border-t border-slate-800/80">
        <button
          onClick={onOpenSettings}
          className="w-full p-2.5 rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 transition-colors text-left group"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isRemote ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400'}`} />
              AI Engine
            </span>
            <Settings className="w-3.5 h-3.5 text-slate-500 group-hover:text-indigo-400 transition-colors" />
          </div>
          <div className="text-xs font-medium text-white truncate">{providerMeta.label}</div>
          <div className="text-[10px] font-mono text-slate-500 truncate mt-0.5">
            {aiSettings.provider === 'local' ? 'Instant zero-key mode • Click to add API' : aiSettings.model}
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top bar toggle */}
      <button
        onClick={onToggleMobile}
        className="lg:hidden fixed top-3 left-3 z-40 p-2 rounded-lg bg-slate-900/90 border border-slate-700 text-slate-200 shadow-lg"
        aria-label="Open navigation"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Desktop */}
      <div className="hidden lg:flex h-screen sticky top-0">{sidebarContent}</div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={onToggleMobile} />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
