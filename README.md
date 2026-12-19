# VibeKit Studio — 9-in-1 AI Micro-Tools & Prototypes

A unified local workspace implementing all 9 rapid AI prototypes across **Micro-Tools & Finance Utilities**, **Content & Productivity**, and **Quick "Just for Fun" Builds**.

Every tool works **out-of-the-box with zero API keys** via built-in local engines (real `pdf.js` parsing, CSV anomaly detection, SQL/Excel compilers, Canvas edge-connected background matting, and interactive simulators) and upgrades seamlessly when you add an API key (**Google Gemini**, **OpenAI**, **Anthropic Claude**) or connect local **Ollama** in the **AI Engine** settings panel.

## Included Tools (9/9)

### Micro-Tools & Finance Utilities
1. **1-Click PDF / Filing Extractor** — Drop earnings releases, 10-Ks, or contracts (`.pdf`/`.txt`) to extract key numbers, risk red flags, footnotes, and export CSV/JSON/Markdown.
2. **Natural Language to SQL / Excel Formula Helper** — Paste a SQL DDL schema or spreadsheet layout, ask in plain English, and get dialect-aware SQL queries or Excel/Sheets formulas with explanations and simulated preview.
3. **Personal Expense & Receipt Categorizer** — Upload bank statement CSVs or scan receipt photos to auto-tag categories, detect duplicate/spike anomalies, visualize spending, and export categorized CSVs.

### Content & Productivity
4. **Article-to-LinkedIn Post / Carousel Drafter** — Fetch live article URLs (via built-in local Express proxy) or paste notes to draft LinkedIn posts, X threads, explainers, and interactive slide carousels in your voice.
5. **Meeting / Lecture Action-Item Bot** — Upload `.txt`/`.vtt`/`.srt` transcripts, load audio files, or use live browser microphone dictation to get a 3-bullet summary, open questions, and an interactive to-do checklist.
6. **Custom Flashcard & Quiz Generator** — Turn class notes or PDF textbook chapters into a 3D spaced-repetition flashcard deck, graded multiple-choice quiz, and Anki `.tsv` export.

### Quick "Just for Fun" Builds
7. **Mini Niche Chatbot** — Single-purpose personas (Mock Interviewer, Jargon Translator, Socratic Tutor, VC Pitch Roaster) plus a custom system prompt builder.
8. **Interactive Calculator / Simulator** — Live Compound Interest visualizer, DCF Valuation Sensitivity heatmap, 14-Day Habit Tracker, and a 1-Prompt HTML/JS Widget Builder with `.html` export.
9. **Smart Background Remover / Image Tagger** — Batch local edge-connected background removal with click-to-sample eyedropper, before/after split slider, dominant color palette & auto-tagger, JSON manifest export, plus a standalone Python CLI (`scripts/batch_image_clean.py`).

## Quick Start

```bash
npm install
npm run dev
```

- Web App: `http://localhost:5173`
- Local API Proxy (URL fetcher & CORS-free LLM router): `http://localhost:3001`
