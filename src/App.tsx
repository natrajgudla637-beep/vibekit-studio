import React, { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { SettingsModal } from './components/SettingsModal';
import { DashboardHome } from './components/DashboardHome';
import { PdfFilingExtractor } from './tools/PdfFilingExtractor';
import { SqlExcelHelper } from './tools/SqlExcelHelper';
import { ExpenseCategorizer } from './tools/ExpenseCategorizer';
import { LinkedinDrafter } from './tools/LinkedinDrafter';
import { MeetingActionBot } from './tools/MeetingActionBot';
import { FlashcardQuizGen } from './tools/FlashcardQuizGen';
import { NicheChatbot } from './tools/NicheChatbot';
import { InteractiveSimulator } from './tools/InteractiveSimulator';
import { ImageStudio } from './tools/ImageStudio';
import { AISettings, ToolId } from './types';
import { loadAISettings, saveAISettings } from './lib/ai';

export default function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('home');
  const [aiSettings, setAiSettings] = useState<AISettings>(() => loadAISettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSaveSettings = (next: AISettings) => {
    setAiSettings(next);
    saveAISettings(next);
  };

  const renderTool = () => {
    switch (activeTool) {
      case 'home':
        return (
          <DashboardHome
            onSelectTool={setActiveTool}
            aiSettings={aiSettings}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        );
      case 'pdf-extractor':
        return <PdfFilingExtractor aiSettings={aiSettings} />;
      case 'sql-excel-helper':
        return <SqlExcelHelper aiSettings={aiSettings} />;
      case 'expense-categorizer':
        return <ExpenseCategorizer aiSettings={aiSettings} />;
      case 'linkedin-drafter':
        return <LinkedinDrafter aiSettings={aiSettings} />;
      case 'meeting-bot':
        return <MeetingActionBot aiSettings={aiSettings} />;
      case 'flashcard-quiz':
        return <FlashcardQuizGen aiSettings={aiSettings} />;
      case 'niche-chatbot':
        return <NicheChatbot aiSettings={aiSettings} />;
      case 'interactive-simulator':
        return <InteractiveSimulator aiSettings={aiSettings} />;
      case 'image-studio':
        return <ImageStudio aiSettings={aiSettings} />;
    }
  };

  return (
    <div className="min-h-screen flex bg-[#0b0e14] text-slate-100">
      <Sidebar
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        aiSettings={aiSettings}
        onOpenSettings={() => setSettingsOpen(true)}
        mobileOpen={mobileOpen}
        onToggleMobile={() => setMobileOpen((v) => !v)}
      />

      <main className="flex-1 min-w-0 overflow-y-auto pt-12 lg:pt-0 pb-12">
        {renderTool()}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={aiSettings}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
