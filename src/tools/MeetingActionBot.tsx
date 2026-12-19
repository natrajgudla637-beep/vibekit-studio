import React, { useState, useRef } from 'react';
import {
  ClipboardCheck,
  Upload,
  Mic,
  MicOff,
  Sparkles,
  CheckCircle2,
  Circle,
  HelpCircle,
  Copy,
  Check,
  Loader2,
  Plus,
  Volume2,
  ListChecks,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, isRemoteAIEnabled } from '../lib/ai';
import { copyToClipboard, downloadJSON } from '../lib/export';

interface ActionItem {
  id: string;
  task: string;
  owner: string;
  due: string;
  priority: 'High' | 'Medium' | 'Low';
  done: boolean;
}

interface MeetingOutput {
  title: string;
  threeBulletSummary: string[];
  openQuestions: string[];
  actionItems: ActionItem[];
}

const SAMPLE_MEETING = `Q4 Product & FinOps Sync — Oct 18, 2026
Attendees: Priya (PM), Arjun (Eng Lead), Maya (Finance), Liam (Design)

Priya: Thanks everyone for joining. Main goal today is locking the v2 launch scope for November 10th and reviewing cloud inference costs.
Arjun: On engineering, the PDF parser and SQL helper are both passing integration tests. However, GPU costs jumped 28% this month because we're calling the large model for simple CSV tagging. I will ship a hybrid local-first router by Wednesday Oct 22 so routine jobs cost zero.
Maya: That helps a lot. Do we know whether Enterprise customers will require SOC-2 audit logs before signing annual renewals? Also, I need to finalize the updated unit economics spreadsheet by Friday Oct 24.
Liam: I'll finish the mobile responsive drawer and dark-mode contrast audit by Thursday Oct 23. One open question — should we allow users to export slide carousels directly as PDF or just Markdown first?
Priya: Let's ship Markdown first and add PDF export in v2.1. Action item for me: schedule a security review with Legal by Tuesday Oct 21 and send out beta invites to our top 15 design partners next Monday.
Arjun: Also, who is owning the onboarding walkthrough video? Should we record a 90-second demo before launch?
Priya: Good catch — let's decide that by Thursday.`;

function analyzeTranscriptLocally(text: string): MeetingOutput {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const title = lines[0]?.length < 90 ? lines[0] : 'Meeting / Lecture Notes';

  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);

  // Extract 3 crisp summary bullets
  const summaryCandidates = sentences.filter((s) => !s.endsWith('?') && !/^Attendees:/i.test(s));
  const threeBulletSummary = [
    summaryCandidates[1] || summaryCandidates[0] || 'Reviewed current project milestones and core priorities.',
    summaryCandidates[Math.floor(summaryCandidates.length / 2)] || 'Aligned on immediate technical and operational trade-offs.',
    summaryCandidates[summaryCandidates.length - 1] || 'Confirmed next steps, owners, and follow-up timeline.',
  ].map((s) => s.replace(/^[A-Z][a-z]+:\s*/, ''));

  // Extract open questions
  const openQuestions = sentences
    .filter((s) => s.includes('?') || /\b(open question|unclear|tbd|decide whether|should we)\b/i.test(s))
    .map((s) => s.replace(/^[A-Z][a-z]+:\s*/, ''))
    .slice(0, 6);

  // Extract action items
  const actionItems: ActionItem[] = [];
  const actionPattern = /\b(i will|i'll|need to|action item|schedule|finalize|ship|finish|send out|deliver|review|prepare|follow up|build)\b/i;

  for (const line of lines) {
    const speakerMatch = line.match(/^([A-Z][a-z]+):\s*(.*)$/);
    const speaker = speakerMatch ? speakerMatch[1] : 'Team';
    const body = speakerMatch ? speakerMatch[2] : line;
    const subSentences = body.split(/(?<=[.!?])\s+/);

    for (const s of subSentences) {
      if (actionPattern.test(s) && !s.endsWith('?') && s.length > 18) {
        const dueMatch = s.match(/\b(by\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|next\s+\w+|Oct\s+\d+|Nov\s+\d+|\w+\s+\d+)|next\s+\w+)\b/i);
        const priority: ActionItem['priority'] = /urgent|asap|tuesday|wednesday|security|launch|cost/i.test(s)
          ? 'High'
          : /friday|thursday|next/i.test(s)
          ? 'Medium'
          : 'Low';
        const cleanedTask = s
          .replace(/^(Action item for me:\s*|Also,\s*)/i, '')
          .replace(/^(I will|I'll|I need to)\s+/i, '')
          .trim();
        actionItems.push({
          id: `act-${actionItems.length + 1}-${Date.now()}`,
          task: cleanedTask.charAt(0).toUpperCase() + cleanedTask.slice(1),
          owner: speaker,
          due: dueMatch ? dueMatch[1] : 'This week',
          priority,
          done: false,
        });
      }
    }
  }

  return {
    title,
    threeBulletSummary,
    openQuestions: openQuestions.length > 0 ? openQuestions : ['No explicit open questions detected in transcript.'],
    actionItems:
      actionItems.length > 0
        ? actionItems
        : [
            {
              id: `act-fallback-${Date.now()}`,
              task: 'Review notes and confirm follow-up owners',
              owner: 'Owner TBD',
              due: 'Next sync',
              priority: 'Medium',
              done: false,
            },
          ],
  };
}

export const MeetingActionBot: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [transcript, setTranscript] = useState(SAMPLE_MEETING);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newTaskText, setNewTaskText] = useState('');
  const [result, setResult] = useState<MeetingOutput>(() => analyzeTranscriptLocally(SAMPLE_MEETING));

  const recognitionRef = useRef<any>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);

  const toggleLiveMic = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Live microphone transcription requires Chrome or Edge Web Speech API. You can still paste or upload transcripts/audio!');
      return;
    }

    if (recording && recognitionRef.current) {
      recognitionRef.current.stop();
      setRecording(false);
      return;
    }

    const rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (event: any) => {
      let appended = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          appended += event.results[i][0].transcript + ' ';
        }
      }
      if (appended.trim()) {
        setTranscript((prev) => `${prev}${prev.endsWith('\n') ? '' : '\n'}Speaker: ${appended.trim()}`);
      }
    };
    rec.onerror = () => setRecording(false);
    rec.onend = () => setRecording(false);
    rec.start();
    recognitionRef.current = rec;
    setRecording(true);
  };

  const handleTranscriptUpload = async (file: File) => {
    const text = await file.text();
    // Clean VTT/SRT timestamps if present
    const cleaned = text
      .replace(/^WEBVTT.*$/gm, '')
      .replace(/^\d+\s*$/gm, '')
      .replace(/\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    setTranscript(cleaned);
    await handleExtract(cleaned);
  };

  const handleAudioUpload = (file: File) => {
    setAudioUrl(URL.createObjectURL(file));
    setAudioName(file.name);
  };

  const handleExtract = async (input = transcript) => {
    if (!input.trim()) return;
    setLoading(true);
    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const raw = await callLLM(aiSettings, {
          jsonMode: true,
          temperature: 0.2,
          systemPrompt:
            'You are a sharp chief-of-staff meeting assistant. Produce strict JSON: {"title":string,"threeBulletSummary":[string,string,string],"openQuestions":string[],"actionItems":[{"task":string,"owner":string,"due":string,"priority":"High"|"Medium"|"Low"}]}',
          messages: [{ role: 'user', content: input.slice(0, 24000) }],
        });
        const parsed = extractJSON<{
          title: string;
          threeBulletSummary: string[];
          openQuestions: string[];
          actionItems: Omit<ActionItem, 'id' | 'done'>[];
        }>(raw);
        setResult({
          title: parsed.title || 'Meeting Notes',
          threeBulletSummary: (parsed.threeBulletSummary || []).slice(0, 3),
          openQuestions: parsed.openQuestions || [],
          actionItems: (parsed.actionItems || []).map((a, idx) => ({
            ...a,
            id: `ai-${idx}-${Date.now()}`,
            done: false,
          })),
        });
      } else {
        setResult(analyzeTranscriptLocally(input));
      }
    } catch {
      setResult(analyzeTranscriptLocally(input));
    } finally {
      setLoading(false);
    }
  };

  const toggleDone = (id: string) => {
    setResult((prev) => ({
      ...prev,
      actionItems: prev.actionItems.map((a) => (a.id === id ? { ...a, done: !a.done } : a)),
    }));
  };

  const addManualTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim()) return;
    setResult((prev) => ({
      ...prev,
      actionItems: [
        ...prev.actionItems,
        {
          id: `manual-${Date.now()}`,
          task: newTaskText.trim(),
          owner: 'Me',
          due: 'TBD',
          priority: 'Medium',
          done: false,
        },
      ],
    }));
    setNewTaskText('');
  };

  const copyMarkdown = async () => {
    const md = [
      `# ${result.title}`,
      '',
      '## 3-Bullet Summary',
      ...result.threeBulletSummary.map((b) => `- ${b}`),
      '',
      '## Open Questions',
      ...result.openQuestions.map((q) => `- ${q}`),
      '',
      '## Action Items',
      ...result.actionItems.map((a) => `- [${a.done ? 'x' : ' '}] **${a.task}** (${a.owner} • Due: ${a.due} • ${a.priority})`),
    ].join('\n');
    await copyToClipboard(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const doneCount = result.actionItems.filter((a) => a.done).length;

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <ClipboardCheck className="w-5 h-5 text-violet-400" />
            Meeting / Lecture Action-Item Bot
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Feed a transcript (.txt/.vtt/.srt), record live via microphone, or stage an audio file to extract a 3-bullet summary, open questions, and a to-do checklist.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.vtt,.srt,.md"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleTranscriptUpload(f);
            }}
          />
          <input
            ref={audioRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleAudioUpload(f);
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" /> Upload Transcript
          </button>
          <button
            onClick={() => audioRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Volume2 className="w-3.5 h-3.5" /> Load Audio
          </button>
          <button
            onClick={toggleLiveMic}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
              recording
                ? 'bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse'
                : 'bg-violet-600 hover:bg-violet-500 border-violet-500 text-white'
            }`}
          >
            {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {recording ? 'Stop Dictation' : 'Live Mic'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Transcript & Audio Player */}
        <div className="lg:col-span-5 space-y-4">
          {audioUrl && (
            <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2">
              <div className="text-xs font-semibold text-violet-300 truncate">Audio Loaded: {audioName}</div>
              <audio controls src={audioUrl} className="w-full h-9" />
              <div className="text-[11px] text-slate-400">
                Play alongside your notes or use Live Mic / upload a `.vtt` transcript to auto-extract tasks.
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Meeting / Lecture Transcript
              </span>
              <button
                onClick={() => setTranscript(SAMPLE_MEETING)}
                className="text-[11px] text-violet-400 hover:text-violet-300"
              >
                Reset sample
              </button>
            </div>
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              rows={16}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-slate-200 leading-relaxed focus:outline-none focus:border-violet-500"
            />
            <button
              onClick={() => handleExtract()}
              disabled={loading || !transcript.trim()}
              className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Extract Summary & Action Items
            </button>
          </div>
        </div>

        {/* Right: Structured Summary, Questions & Checklist */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white">{result.title}</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={copyMarkdown}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied MD' : 'Copy Notes'}
                </button>
                <button
                  onClick={() => downloadJSON(result, 'meeting_action_items.json')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300"
                >
                  JSON
                </button>
              </div>
            </div>

            {/* 3-Bullet Summary */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                3-Bullet Executive Summary
              </div>
              <ul className="space-y-2">
                {result.threeBulletSummary.map((b, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm text-slate-200 bg-slate-950/70 border border-slate-800/80 p-3 rounded-xl">
                    <span className="w-5 h-5 rounded-full bg-violet-500/20 text-violet-300 font-mono text-xs flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed">{b}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Open Questions */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5" /> Open Questions ({result.openQuestions.length})
              </div>
              <div className="space-y-1.5">
                {result.openQuestions.map((q, i) => (
                  <div key={i} className="px-3.5 py-2.5 rounded-xl bg-amber-500/[0.06] border border-amber-500/20 text-xs text-amber-100">
                    {q}
                  </div>
                ))}
              </div>
            </div>

            {/* Interactive Action Items */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <ListChecks className="w-3.5 h-3.5" /> To-Do Action Items
                </div>
                <span className="text-xs font-mono text-slate-400">
                  {doneCount} / {result.actionItems.length} completed
                </span>
              </div>

              <div className="space-y-2">
                {result.actionItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => toggleDone(item.id)}
                    className={`cursor-pointer p-3 rounded-xl border transition-all flex items-start gap-3 ${
                      item.done
                        ? 'bg-slate-950/40 border-slate-800/60 opacity-60'
                        : 'bg-slate-950 border-slate-800 hover:border-violet-500/40'
                    }`}
                  >
                    {item.done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className={`text-sm font-medium ${item.done ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                        {item.task}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                          Owner: {item.owner}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                          Due: {item.due}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            item.priority === 'High'
                              ? 'bg-rose-500/15 text-rose-300'
                              : item.priority === 'Medium'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {item.priority}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={addManualTask} className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  placeholder="Add custom action item..."
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-violet-500"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
