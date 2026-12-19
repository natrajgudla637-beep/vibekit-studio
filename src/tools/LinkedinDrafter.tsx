import React, { useState } from 'react';
import {
  Share2,
  Globe,
  Sparkles,
  Copy,
  Check,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Layers,
  FileText,
  MessageSquareText,
  BookOpen,
  Download,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, isRemoteAIEnabled } from '../lib/ai';
import { copyToClipboard, downloadBlob } from '../lib/export';

type FormatType = 'linkedin' | 'thread' | 'explainer' | 'carousel';
type ToneType = 'analytical' | 'founder' | 'contrarian' | 'executive';

interface CarouselSlide {
  slideNumber: number;
  headline: string;
  body: string;
  takeaway: string;
}

interface DraftResult {
  hook: string;
  postText: string;
  threadTweets: string[];
  slides: CarouselSlide[];
  hashtags: string[];
}

const SAMPLE_ARTICLE = `Title: Why Small Specialized AI Micro-Tools Are Outperforming Bloated Enterprise Suites in 2026

Across finance, operations, and product teams, a quiet shift is underway. Instead of waiting nine months for enterprise software vendors to ship rigid workflows, individual analysts and operators are assembling focused, single-purpose AI micro-tools in under an hour.

Three forces explain this shift:
1. Context precision beats platform sprawl: A tiny utility tailored to a team's exact SQL schema or 10-K checklist produces dramatically higher accuracy than a generic all-in-one dashboard.
2. Zero onboarding friction: Single-screen tools with clear inputs and immediate CSV/JSON exports get adopted in minutes rather than requiring mandatory training sessions.
3. Local-first economics: Combining deterministic browser logic (PDF parsing, CSV anomaly math, Canvas image processing) with targeted LLM calls slashes API spend by 80% while keeping sensitive data on the user's machine.

The takeaway for builders: Stop trying to boil the ocean with a 50-feature platform. Ship one sharp utility that eliminates a recurring 20-minute headache—and compose them into your personal toolkit.`;

const TONE_META: Record<ToneType, { label: string; hookPrefix: string; closer: string }> = {
  analytical: {
    label: 'Analytical & Data-Driven',
    hookPrefix: 'The data is clear:',
    closer: 'What recurring 20-minute workflow are you automating next?',
  },
  founder: {
    label: 'Founder / Builder Story',
    hookPrefix: 'Unpopular builder lesson from shipping fast:',
    closer: 'Build small, ship today, iterate tomorrow. What are you building this week?',
  },
  contrarian: {
    label: 'Contrarian Hot Take',
    hookPrefix: 'Hot take: 90% of enterprise SaaS suites are already obsolete.',
    closer: 'Disagree? Drop your counter-example below.',
  },
  executive: {
    label: 'Executive Brief',
    hookPrefix: 'Strategic shift worth watching:',
    closer: 'Key question for leadership teams: Where can focused micro-tools cut cycle time this quarter?',
  },
};

function generateDraftLocally(source: string, tone: ToneType, customVoice: string): DraftResult {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 15);
  const titleLine = (lines[0] || 'Key Insights from Research').replace(/^Title:\s*/i, '');
  const sentences = source
    .replace(/^Title:.*\n/i, '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 25);

  const keyPoints = sentences.slice(0, 5);
  const meta = TONE_META[tone];
  const voiceTag = customVoice.trim() ? `\n\n[Voice note applied: ${customVoice.trim()}]` : '';
  const hook = `${meta.hookPrefix} ${titleLine}`;

  const postText = [
    hook,
    '',
    keyPoints[0] || 'A major operational shift is happening right now.',
    '',
    'Here is what stands out:',
    ...keyPoints.slice(1, 4).map((p, idx) => `${idx + 1}. ${p}`),
    '',
    `Bottom line: ${keyPoints[keyPoints.length - 1] || 'Focused execution wins.'}`,
    '',
    meta.closer + voiceTag,
  ].join('\n');

  const threadTweets = [
    `1/ ${hook} 🧵👇`,
    ...keyPoints.slice(0, 4).map((p, i) => `${i + 2}/ ${p}`),
    `${Math.min(keyPoints.length, 4) + 2}/ TL;DR — ${meta.closer}`,
  ];

  const slides: CarouselSlide[] = [
    {
      slideNumber: 1,
      headline: titleLine.length > 96 ? `${titleLine.slice(0, 96).replace(/\s+\S*$/, '')}…` : titleLine,
      body: meta.hookPrefix,
      takeaway: 'Swipe for the 4-minute breakdown ->',
    },
    ...keyPoints.slice(0, 4).map((pt, idx) => ({
      slideNumber: idx + 2,
      headline: `Insight #${idx + 1}`,
      body: pt,
      takeaway: idx === 0 ? 'Why it matters now' : idx === 1 ? 'Operational impact' : 'Practical edge',
    })),
    {
      slideNumber: Math.min(keyPoints.length, 4) + 2,
      headline: 'Actionable Takeaway',
      body: keyPoints[keyPoints.length - 1] || 'Start with one high-friction workflow and build a sharp prototype.',
      takeaway: meta.closer,
    },
  ];

  return {
    hook,
    postText,
    threadTweets,
    slides,
    hashtags: ['#AIWorkflows', '#Productivity', '#BuildInPublic', '#FinTech', '#MicroTools'],
  };
}

export const LinkedinDrafter: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [urlInput, setUrlInput] = useState('');
  const [sourceText, setSourceText] = useState(SAMPLE_ARTICLE);
  const [format, setFormat] = useState<FormatType>('linkedin');
  const [tone, setTone] = useState<ToneType>('analytical');
  const [customVoice, setCustomVoice] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftResult>(() => generateDraftLocally(SAMPLE_ARTICLE, 'analytical', ''));
  const [slideIdx, setSlideIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  const handleFetchUrl = async () => {
    if (!urlInput.trim()) return;
    setError(null);
    setFetchingUrl(true);
    try {
      const resp = await fetch('/api/fetch-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not fetch article');
      const combined = `Title: ${data.title}\n\n${data.description ? data.description + '\n\n' : ''}${data.content}`;
      setSourceText(combined);
      await handleGenerate(combined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch URL');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleGenerate = async (textOverride?: string) => {
    const src = textOverride ?? sourceText;
    if (!src.trim()) return;
    setError(null);
    setGenerating(true);
    setSlideIdx(0);
    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const raw = await callLLM(aiSettings, {
          jsonMode: true,
          temperature: 0.55,
          systemPrompt: `You are an elite B2B LinkedIn & newsletter ghostwriter. Tone: ${TONE_META[tone].label}. ${customVoice ? `Custom voice instructions: ${customVoice}` : ''} Turn the source into strict JSON: {"hook":string,"postText":string,"threadTweets":string[],"slides":[{"slideNumber":number,"headline":string,"body":string,"takeaway":string}],"hashtags":string[]}`,
          messages: [{ role: 'user', content: src.slice(0, 14000) }],
        });
        setDraft(extractJSON<DraftResult>(raw));
      } else {
        setDraft(generateDraftLocally(src, tone, customVoice));
      }
    } catch (err) {
      setError(`${err instanceof Error ? err.message : 'Generation error'} — using local drafter.`);
      setDraft(generateDraftLocally(src, tone, customVoice));
    } finally {
      setGenerating(false);
    }
  };

  const activeCopyText =
    format === 'linkedin'
      ? `${draft.postText}\n\n${draft.hashtags.join(' ')}`
      : format === 'thread'
      ? draft.threadTweets.join('\n\n')
      : format === 'explainer'
      ? `# ${draft.hook}\n\n${draft.slides.map((s) => `## ${s.headline}\n${s.body}\n_${s.takeaway}_`).join('\n\n')}`
      : draft.slides.map((s) => `Slide ${s.slideNumber}: ${s.headline}\n${s.body}\nTakeaway: ${s.takeaway}`).join('\n\n---\n\n');

  const handleCopy = async () => {
    await copyToClipboard(activeCopyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const currentSlide = draft.slides[Math.min(slideIdx, Math.max(0, draft.slides.length - 1))];

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <Share2 className="w-5 h-5 text-indigo-400" />
            Article-to-LinkedIn Post / Carousel Drafter
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Paste a live news URL or research note to generate a LinkedIn post, thread, simplified explainer, or interactive slide carousel.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Input & Tone Controls */}
        <div className="lg:col-span-5 space-y-4">
          {/* URL Fetcher */}
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-indigo-400" /> Import from Article URL
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/article..."
                className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={handleFetchUrl}
                disabled={fetchingUrl || !urlInput.trim()}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
              >
                {fetchingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Fetch'}
              </button>
            </div>
          </div>

          {/* Raw Source + Tone */}
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Source Research Note / Article
              </label>
              <button
                onClick={() => setSourceText(SAMPLE_ARTICLE)}
                className="text-[11px] text-indigo-400 hover:text-indigo-300"
              >
                Load sample
              </button>
            </div>
            <textarea
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              rows={9}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 leading-relaxed focus:outline-none focus:border-indigo-500"
            />

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">Tone / Voice</label>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(TONE_META) as ToneType[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTone(t)}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border text-left transition-colors ${
                      tone === t
                        ? 'bg-indigo-500/15 border-indigo-500 text-indigo-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {TONE_META[t].label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={customVoice}
                onChange={(e) => setCustomVoice(e.target.value)}
                placeholder="Optional: e.g. 'Short punchy sentences, no emojis, cite exact numbers'"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              onClick={() => handleGenerate()}
              disabled={generating || !sourceText.trim()}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Draft All Formats
            </button>

            {error && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Right: Multi-Format Output Studio */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 overflow-hidden">
            {/* Format Tabs */}
            <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/60 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto">
                {[
                  { id: 'linkedin', label: 'LinkedIn Post', icon: FileText },
                  { id: 'carousel', label: 'Slide Carousel', icon: Layers },
                  { id: 'thread', label: 'X Thread', icon: MessageSquareText },
                  { id: 'explainer', label: 'Explainer', icon: BookOpen },
                ].map((f) => {
                  const Icon = f.icon;
                  const active = format === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => setFormat(f.id as FormatType)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={() => downloadBlob(activeCopyText, `vibekit_${format}.md`, 'text/markdown')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> .md
                </button>
              </div>
            </div>

            {/* Content Preview */}
            <div className="p-5">
              {format === 'linkedin' && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800/80 pb-2">
                      <span>Editable LinkedIn Draft</span>
                      <span className="font-mono">{draft.postText.length} / 3,000 chars</span>
                    </div>
                    <textarea
                      value={draft.postText}
                      onChange={(e) => setDraft({ ...draft, postText: e.target.value })}
                      rows={13}
                      className="w-full bg-transparent text-sm text-slate-100 leading-relaxed focus:outline-none resize-y"
                    />
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80">
                      {draft.hashtags.map((tag) => (
                        <span key={tag} className="text-xs font-medium text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded-md">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {format === 'carousel' && currentSlide && (
                <div className="space-y-4">
                  {/* Visual Slide Canvas */}
                  <div className="aspect-[4/3] max-h-[380px] w-full mx-auto rounded-2xl bg-gradient-to-br from-[#161e35] via-[#111728] to-[#0d1220] border border-indigo-500/30 p-8 flex flex-col justify-between shadow-xl">
                    <div className="flex items-center justify-between text-xs font-mono text-indigo-300/80">
                      <span>SLIDE {currentSlide.slideNumber} / {draft.slides.length}</span>
                      <span>VIBEKIT DECK</span>
                    </div>
                    <div className="space-y-3 my-auto">
                      <h3 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                        {currentSlide.headline}
                      </h3>
                      <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                        {currentSlide.body}
                      </p>
                    </div>
                    <div className="pt-4 border-t border-indigo-500/20 text-xs font-semibold text-indigo-300">
                      {currentSlide.takeaway}
                    </div>
                  </div>

                  {/* Carousel Nav */}
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                      disabled={slideIdx === 0}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1"
                    >
                      <ChevronLeft className="w-4 h-4" /> Prev Slide
                    </button>
                    <div className="flex items-center gap-1.5">
                      {draft.slides.map((s, idx) => (
                        <button
                          key={s.slideNumber}
                          onClick={() => setSlideIdx(idx)}
                          className={`h-2 rounded-full transition-all ${
                            idx === slideIdx ? 'w-6 bg-indigo-400' : 'w-2 bg-slate-700 hover:bg-slate-600'
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      onClick={() => setSlideIdx((i) => Math.min(draft.slides.length - 1, i + 1))}
                      disabled={slideIdx >= draft.slides.length - 1}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1"
                    >
                      Next Slide <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {format === 'thread' && (
                <div className="space-y-3">
                  {draft.threadTweets.map((tweet, idx) => (
                    <div key={idx} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                        <span>Post {idx + 1} of {draft.threadTweets.length}</span>
                        <span className={tweet.length > 280 ? 'text-rose-400' : 'text-emerald-400'}>
                          {tweet.length} / 280
                        </span>
                      </div>
                      <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">{tweet}</p>
                    </div>
                  ))}
                </div>
              )}

              {format === 'explainer' && (
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-5 space-y-4">
                  <h3 className="text-lg font-bold text-white">{draft.hook}</h3>
                  <div className="space-y-3">
                    {draft.slides.map((s) => (
                      <div key={s.slideNumber} className="border-l-2 border-indigo-500/50 pl-3.5 space-y-1">
                        <div className="text-xs font-semibold text-indigo-300">{s.headline}</div>
                        <p className="text-sm text-slate-200 leading-relaxed">{s.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
