export type ToolId =
  | 'home'
  | 'pdf-extractor'
  | 'sql-excel-helper'
  | 'expense-categorizer'
  | 'linkedin-drafter'
  | 'meeting-bot'
  | 'flashcard-quiz'
  | 'niche-chatbot'
  | 'interactive-simulator'
  | 'image-studio';

export type AIProvider = 'local' | 'gemini' | 'openai' | 'anthropic' | 'ollama';

export interface AISettings {
  provider: AIProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface ToolMeta {
  id: Exclude<ToolId, 'home'>;
  name: string;
  shortName: string;
  category: 'Micro-Tools & Finance Utilities' | 'Content & Productivity' | 'Quick "Just for Fun" Builds';
  tagline: string;
  description: string;
  accent: string;
  badge: string;
}

export const TOOLS: ToolMeta[] = [
  {
    id: 'pdf-extractor',
    name: '1-Click PDF / Filing Extractor',
    shortName: 'PDF & Filing Extractor',
    category: 'Micro-Tools & Finance Utilities',
    tagline: 'Earnings releases, 10-Ks, or contracts -> clean JSON/CSV tables, red flags & footnotes',
    description: 'Drop in an earnings release, annual report, or contract PDF and extract structured numbers, risk red flags, and key footnotes.',
    accent: 'emerald',
    badge: 'Finance',
  },
  {
    id: 'sql-excel-helper',
    name: 'NL to SQL / Excel Formula Helper',
    shortName: 'SQL & Excel Helper',
    category: 'Micro-Tools & Finance Utilities',
    tagline: 'Paste a schema or spreadsheet description -> exact SQL query or Excel formula',
    description: 'Translate plain-English business questions into production SQL queries or Excel/Sheets formulas with step-by-step explanations and live preview.',
    accent: 'cyan',
    badge: 'Data',
  },
  {
    id: 'expense-categorizer',
    name: 'Personal Expense & Receipt Categorizer',
    shortName: 'Expense Categorizer',
    category: 'Micro-Tools & Finance Utilities',
    tagline: 'Bank CSVs & receipt photos -> auto-tagged categories, charts & anomaly flags',
    description: 'Upload bank statements or receipt images to automatically categorize spending, detect duplicate or spike anomalies, and export clean CSVs.',
    accent: 'amber',
    badge: 'Personal Fin',
  },
  {
    id: 'linkedin-drafter',
    name: 'Article-to-LinkedIn / Carousel Drafter',
    shortName: 'LinkedIn & Carousel',
    category: 'Content & Productivity',
    tagline: 'Paste a URL or research note -> structured post, thread, explainer, or slide deck',
    description: 'Fetch any article link or paste research notes to craft LinkedIn posts, X threads, simplified explainers, and interactive slide carousels in your voice.',
    accent: 'indigo',
    badge: 'Content',
  },
  {
    id: 'meeting-bot',
    name: 'Meeting / Lecture Action-Item Bot',
    shortName: 'Action-Item Bot',
    category: 'Content & Productivity',
    tagline: 'Transcript, live mic, or audio -> 3-bullet summary, open questions & to-do list',
    description: 'Drop a meeting transcript, lecture notes, or audio recording to extract a crisp 3-bullet summary, open questions, and an interactive checklist.',
    accent: 'violet',
    badge: 'Productivity',
  },
  {
    id: 'flashcard-quiz',
    name: 'Custom Flashcard & Quiz Generator',
    shortName: 'Flashcards & Quiz',
    category: 'Content & Productivity',
    tagline: 'Class notes or PDF chapter -> 3D active-recall deck & interactive quiz',
    description: 'Turn lecture notes, markdown, or PDF chapters into a spaced-repetition flashcard deck and graded multiple-choice quiz with Anki export.',
    accent: 'pink',
    badge: 'Study',
  },
  {
    id: 'niche-chatbot',
    name: 'Mini Niche Chatbot',
    shortName: 'Niche Chatbot',
    category: 'Quick "Just for Fun" Builds',
    tagline: 'Single-purpose personas: mock interviewer, jargon translator, Socratic tutor & custom',
    description: 'Wrap focused system prompts in a clean conversational UI with switchable expert personas and a custom prompt studio.',
    accent: 'blue',
    badge: 'Chat',
  },
  {
    id: 'interactive-simulator',
    name: 'Interactive Calculator / Simulator',
    shortName: 'Simulators & Builder',
    category: 'Quick "Just for Fun" Builds',
    tagline: 'Compound interest, DCF sensitivity heatmap, habit tracker & 1-prompt widget generator',
    description: 'Explore interactive financial & habit widgets with live sliders, or generate brand-new standalone HTML/JS browser widgets from a single prompt.',
    accent: 'teal',
    badge: 'Interactive',
  },
  {
    id: 'image-studio',
    name: 'Smart Background Remover / Image Tagger',
    shortName: 'BG Remover & Tagger',
    category: 'Quick "Just for Fun" Builds',
    tagline: 'Batch-clean transparent PNGs, extract color palettes & auto-tag images locally',
    description: 'Remove backgrounds locally with live before/after slider & click-to-sample color keying, auto-tag image batches, and export manifests or a Python CLI.',
    accent: 'rose',
    badge: 'Vision',
  },
];

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'local',
  apiKey: '',
  model: 'gemini-2.5-flash',
  baseUrl: '',
};

export const PROVIDER_DEFAULTS: Record<AIProvider, { label: string; defaultModel: string; placeholderKey: string; defaultBaseUrl?: string }> = {
  local: {
    label: 'Smart Local Engine (No API Key)',
    defaultModel: 'built-in-heuristics-v1',
    placeholderKey: '',
  },
  gemini: {
    label: 'Google Gemini API',
    defaultModel: 'gemini-2.5-flash',
    placeholderKey: 'AIza...',
  },
  openai: {
    label: 'OpenAI API',
    defaultModel: 'gpt-4o-mini',
    placeholderKey: 'sk-...',
    defaultBaseUrl: 'https://api.openai.com/v1',
  },
  anthropic: {
    label: 'Anthropic Claude API',
    defaultModel: 'claude-3-5-sonnet-latest',
    placeholderKey: 'sk-ant-...',
  },
  ollama: {
    label: 'Ollama (Local LLM)',
    defaultModel: 'llama3.2',
    placeholderKey: '',
    defaultBaseUrl: 'http://localhost:11434',
  },
};
