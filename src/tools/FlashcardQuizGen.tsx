import React, { useState, useRef } from 'react';
import {
  GraduationCap,
  Upload,
  Sparkles,
  RotateCw,
  Shuffle,
  Download,
  CheckCircle2,
  XCircle,
  Loader2,
  Layers,
  ListChecks,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, isRemoteAIEnabled } from '../lib/ai';
import { extractTextFromPdf } from '../lib/pdf';
import { downloadBlob } from '../lib/export';

interface Flashcard {
  id: string;
  front: string;
  back: string;
  topic: string;
  rating?: 'hard' | 'good' | 'easy';
}

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface StudyPack {
  deckTitle: string;
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
}

const SAMPLE_NOTES = `Corporate Finance & Valuation — Lecture 6 Notes

Discounted Cash Flow (DCF): Intrinsic value of an enterprise equals the present value of its projected Unlevered Free Cash Flows (UFCF) discounted at the Weighted Average Cost of Capital (WACC), plus the present value of the Terminal Value.

Unlevered Free Cash Flow (UFCF): Calculated as EBIT × (1 - Tax Rate) + D&A - Capital Expenditures (CapEx) - Change in Net Working Capital (NWC). Because it is before interest, it belongs to both debt and equity holders.

WACC (Weighted Average Cost of Capital): Represents the blended required return of equity and debt holders, weighted by market values: WACC = (E/V) × Ke + (D/V) × Kd × (1 - Tax Rate). Interest is tax-deductible, creating the debt tax shield.

CAPM (Capital Asset Pricing Model): Estimates Cost of Equity as Ke = Risk-Free Rate + Beta × Equity Risk Premium. Beta measures systematic market risk that cannot be diversified away.

Terminal Value (Gordon Growth Method): Estimates value beyond the explicit forecast period using TV = FCF_(n+1) / (WACC - g), where g is the perpetual growth rate (typically 2%–3%, never exceeding long-term GDP growth).

Enterprise Value vs. Equity Value: Enterprise Value = Equity Value + Total Debt + Preferred Stock + Minority Interest - Cash & Cash Equivalents. Cash is subtracted because an acquirer can use the target's cash to pay down purchase debt.`;

function buildStudyPackLocally(notes: string): StudyPack {
  const lines = notes
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const deckTitle = lines[0]?.length < 85 ? lines[0] : 'Custom Study Deck';

  const flashcards: Flashcard[] = [];
  const termDefRegex = /^([A-Za-z0-9 ()&/-]{3,55}):\s+(.{20,})$/;

  for (const line of lines.slice(1)) {
    const m = line.match(termDefRegex);
    if (m) {
      flashcards.push({
        id: `fc-${flashcards.length + 1}`,
        front: `What is ${m[1].trim()}?`,
        back: m[2].trim(),
        topic: m[1].trim(),
      });
    }
  }

  // Fallback sentence chunking if notes aren't "Term: Definition"
  if (flashcards.length < 3) {
    const sentences = notes
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 35)
      .slice(0, 8);
    sentences.forEach((s, idx) => {
      const words = s.split(' ');
      const cue = words.slice(0, Math.min(6, words.length)).join(' ');
      flashcards.push({
        id: `fc-auto-${idx}`,
        front: `Explain the concept starting with: "${cue}..."`,
        back: s,
        topic: `Concept ${idx + 1}`,
      });
    });
  }

  // Generate multiple-choice quiz questions from flashcards
  const quiz: QuizQuestion[] = flashcards.slice(0, 6).map((card, idx) => {
    const distractors = flashcards
      .filter((_, j) => j !== idx)
      .sort(() => 0.5 - Math.random())
      .slice(0, 3)
      .map((c) => c.back.slice(0, 140) + (c.back.length > 140 ? '...' : ''));

    while (distractors.length < 3) {
      distractors.push(`Unrelated concept definition #${distractors.length + 1}`);
    }

    const correctText = card.back.slice(0, 140) + (card.back.length > 140 ? '...' : '');
    const options = [...distractors];
    const correctIndex = idx % 4;
    options.splice(correctIndex, 0, correctText);

    return {
      id: `q-${idx + 1}`,
      question: `Which description best matches "${card.topic}"?`,
      options,
      correctIndex,
      explanation: card.back,
    };
  });

  return { deckTitle, flashcards, quiz };
}

export const FlashcardQuizGen: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [notes, setNotes] = useState(SAMPLE_NOTES);
  const [pack, setPack] = useState<StudyPack>(() => buildStudyPackLocally(SAMPLE_NOTES));
  const [view, setView] = useState<'flashcards' | 'quiz'>('flashcards');
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (file: File) => {
    setLoading(true);
    try {
      const text =
        file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf'
          ? (await extractTextFromPdf(file)).text
          : await file.text();
      setNotes(text);
      await handleGenerate(text);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async (source = notes) => {
    if (!source.trim()) return;
    setLoading(true);
    setCardIdx(0);
    setFlipped(false);
    setAnswers({});
    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const raw = await callLLM(aiSettings, {
          jsonMode: true,
          temperature: 0.35,
          systemPrompt:
            'You are a cognitive science study coach. Turn the study notes into an active-recall flashcard deck (6-10 cards) and a multiple-choice quiz (5 questions with 4 options each). Return strict JSON: {"deckTitle":string,"flashcards":[{"front":string,"back":string,"topic":string}],"quiz":[{"question":string,"options":[string,string,string,string],"correctIndex":number,"explanation":string}]}',
          messages: [{ role: 'user', content: source.slice(0, 20000) }],
        });
        const parsed = extractJSON<{
          deckTitle: string;
          flashcards: Omit<Flashcard, 'id'>[];
          quiz: Omit<QuizQuestion, 'id'>[];
        }>(raw);
        setPack({
          deckTitle: parsed.deckTitle || 'Study Deck',
          flashcards: (parsed.flashcards || []).map((f, i) => ({ ...f, id: `fc-${i}` })),
          quiz: (parsed.quiz || []).map((q, i) => ({ ...q, id: `q-${i}` })),
        });
      } else {
        setPack(buildStudyPackLocally(source));
      }
    } catch {
      setPack(buildStudyPackLocally(source));
    } finally {
      setLoading(false);
    }
  };

  const rateCard = (rating: 'hard' | 'good' | 'easy') => {
    setPack((prev) => ({
      ...prev,
      flashcards: prev.flashcards.map((c, idx) => (idx === cardIdx ? { ...c, rating } : c)),
    }));
    setFlipped(false);
    setTimeout(() => {
      setCardIdx((i) => (i + 1) % Math.max(1, pack.flashcards.length));
    }, 150);
  };

  const shuffleDeck = () => {
    setPack((prev) => ({
      ...prev,
      flashcards: [...prev.flashcards].sort(() => Math.random() - 0.5),
    }));
    setCardIdx(0);
    setFlipped(false);
  };

  const exportAnki = () => {
    const tsv = pack.flashcards
      .map((c) => `${c.front.replace(/\t|\n/g, ' ')}\t${c.back.replace(/\t|\n/g, ' ')}\t${c.topic}`)
      .join('\n');
    downloadBlob(tsv, 'anki_deck.tsv', 'text/tab-separated-values');
  };

  const currentCard = pack.flashcards[cardIdx];
  const masteredCount = pack.flashcards.filter((c) => c.rating === 'easy' || c.rating === 'good').length;
  const quizScore = pack.quiz.reduce((acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0), 0);
  const answeredCount = Object.keys(answers).length;

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <GraduationCap className="w-5 h-5 text-pink-400" />
            Custom Flashcard & Quiz Generator
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Upload class notes or a textbook PDF chapter to spin up a 3D active-recall deck, interactive quiz, and Anki export.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.txt,.md"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f);
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" /> Upload PDF / Notes
          </button>
          <button
            onClick={exportAnki}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export Anki (.tsv)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Source Notes */}
        <div className="lg:col-span-5 rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Class Notes / Textbook Excerpt
            </span>
            <button
              onClick={() => setNotes(SAMPLE_NOTES)}
              className="text-[11px] text-pink-400 hover:text-pink-300"
            >
              Load Finance sample
            </button>
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={15}
            className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 leading-relaxed focus:outline-none focus:border-pink-500"
          />
          <button
            onClick={() => handleGenerate()}
            disabled={loading || !notes.trim()}
            className="w-full py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-pink-600/20"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Generate Flashcards & Quiz
          </button>
        </div>

        {/* Right: Interactive Study Workspace */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-white">{pack.deckTitle}</div>
              <div className="text-xs text-slate-400">
                {pack.flashcards.length} cards ({masteredCount} mastered) • {pack.quiz.length} quiz questions
              </div>
            </div>
            <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-1">
              <button
                onClick={() => setView('flashcards')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  view === 'flashcards' ? 'bg-pink-500/20 text-pink-300 border border-pink-500/30' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Active Recall
              </button>
              <button
                onClick={() => setView('quiz')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  view === 'quiz' ? 'bg-pink-500/20 text-pink-300 border border-pink-500/30' : 'text-slate-400 hover:text-white'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" /> Interactive Quiz
              </button>
            </div>
          </div>

          {view === 'flashcards' && currentCard && (
            <div className="space-y-4">
              {/* 3D Flip Card */}
              <div
                onClick={() => setFlipped((f) => !f)}
                className="cursor-pointer perspective-1000 h-72 w-full select-none"
              >
                <div
                  className={`relative w-full h-full transition-transform duration-500 transform-style-3d ${
                    flipped ? 'rotate-y-180' : ''
                  }`}
                >
                  {/* Front */}
                  <div className="absolute inset-0 backface-hidden rounded-2xl bg-gradient-to-br from-[#171d2e] to-[#101522] border border-slate-700/80 p-7 flex flex-col justify-between shadow-xl">
                    <div className="flex items-center justify-between text-xs">
                      <span className="px-2.5 py-0.5 rounded-full bg-pink-500/15 text-pink-300 font-medium">
                        {currentCard.topic}
                      </span>
                      <span className="font-mono text-slate-400">
                        Card {cardIdx + 1} / {pack.flashcards.length}
                      </span>
                    </div>
                    <div className="text-center text-lg sm:text-xl font-semibold text-white px-4">
                      {currentCard.front}
                    </div>
                    <div className="text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                      <RotateCw className="w-3.5 h-3.5" /> Click card to reveal answer
                    </div>
                  </div>

                  {/* Back */}
                  <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl bg-gradient-to-br from-[#1b1629] to-[#111524] border border-pink-500/40 p-7 flex flex-col justify-between shadow-xl">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-pink-300 font-semibold uppercase tracking-wider">Answer</span>
                      <span className="font-mono text-slate-400">{currentCard.topic}</span>
                    </div>
                    <div className="text-sm sm:text-base text-slate-100 leading-relaxed overflow-y-auto px-2">
                      {currentCard.back}
                    </div>
                    <div className="text-center text-[11px] text-slate-400">
                      Rate recall below to advance
                    </div>
                  </div>
                </div>
              </div>

              {/* Spaced Repetition Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={shuffleDeck}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                >
                  <Shuffle className="w-3.5 h-3.5" /> Shuffle
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => rateCard('hard')}
                    className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-300"
                  >
                    Hard (Review Again)
                  </button>
                  <button
                    onClick={() => rateCard('good')}
                    className="px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-semibold text-amber-300"
                  >
                    Good
                  </button>
                  <button
                    onClick={() => rateCard('easy')}
                    className="px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-semibold text-emerald-300"
                  >
                    Easy (Mastered)
                  </button>
                </div>
              </div>
            </div>
          )}

          {view === 'quiz' && (
            <div className="space-y-4">
              {answeredCount > 0 && (
                <div className="rounded-xl bg-slate-900 border border-slate-800 px-4 py-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-300">
                    Progress: <strong className="text-white">{answeredCount} / {pack.quiz.length}</strong> answered
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    Score: {quizScore} / {pack.quiz.length} ({Math.round((quizScore / Math.max(1, pack.quiz.length)) * 100)}%)
                  </span>
                </div>
              )}

              {pack.quiz.map((q, qi) => {
                const chosen = answers[q.id];
                const hasAnswered = chosen !== undefined;
                return (
                  <div key={q.id} className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-3">
                    <div className="text-sm font-semibold text-white">
                      <span className="text-pink-400 font-mono mr-2">Q{qi + 1}.</span>
                      {q.question}
                    </div>
                    <div className="space-y-2">
                      {q.options.map((opt, oi) => {
                        const isCorrect = oi === q.correctIndex;
                        const isSelected = chosen === oi;
                        let style = 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700';
                        if (hasAnswered) {
                          if (isCorrect) style = 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200';
                          else if (isSelected) style = 'bg-rose-500/15 border-rose-500/50 text-rose-200';
                          else style = 'bg-slate-950/50 border-slate-800/60 text-slate-500';
                        }
                        return (
                          <button
                            key={oi}
                            disabled={hasAnswered}
                            onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed flex items-start justify-between gap-2 transition-colors ${style}`}
                          >
                            <span>{opt}</span>
                            {hasAnswered && isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                            {hasAnswered && isSelected && !isCorrect && <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />}
                          </button>
                        );
                      })}
                    </div>
                    {hasAnswered && (
                      <div className="text-xs text-slate-300 bg-slate-950/90 border border-slate-800 rounded-xl p-3">
                        <strong className="text-pink-300">Explanation:</strong> {q.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
