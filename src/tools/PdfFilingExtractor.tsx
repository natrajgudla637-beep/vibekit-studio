import React, { useState, useRef } from 'react';
import {
  FileText,
  Upload,
  Sparkles,
  AlertTriangle,
  BookOpen,
  Download,
  Copy,
  Check,
  Loader2,
  Table as TableIcon,
  FileJson,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, isRemoteAIEnabled } from '../lib/ai';
import { extractTextFromPdf } from '../lib/pdf';
import { copyToClipboard, downloadCSV, downloadJSON } from '../lib/export';

interface KeyNumber {
  metric: string;
  value: string;
  period: string;
  change: string;
  context: string;
}

interface RedFlag {
  severity: 'High' | 'Medium' | 'Low';
  title: string;
  excerpt: string;
  explanation: string;
}

interface FootnoteItem {
  reference: string;
  topic: string;
  summary: string;
}

interface ExtractionResult {
  documentType: string;
  entityName: string;
  executiveSummary: string;
  keyNumbers: KeyNumber[];
  redFlags: RedFlag[];
  footnotes: FootnoteItem[];
}

const SAMPLE_EARNINGS = `ACME CLOUD TECHNOLOGIES INC. — Q3 FY2026 EARNINGS RELEASE
For the Quarter Ended September 30, 2026

FINANCIAL HIGHLIGHTS:
- Total Revenue: $418.6 million, up 18.4% YoY (Q3 FY25: $353.5 million).
- Subscription ARR: $1.62 billion, up 21.0% YoY.
- Gross Margin (GAAP): 71.2%, down 210 bps from 73.3% YoY due to elevated GPU inference costs.
- Operating Income (GAAP): $(14.8) million vs. $8.2 million in Q3 FY25.
- Adjusted EBITDA: $62.4 million (14.9% margin), excluding $49.1 million in stock-based compensation and $18.2 million in "one-time" restructuring charges.
- Free Cash Flow: $38.9 million (9.3% FCF margin).
- Cash, Cash Equivalents & Marketable Securities: $612.0 million; Total Debt: $890.0 million (convertible notes maturing May 2027).
- Net Dollar Retention (NDR): 108%, declining from 116% in the prior year period.

SELECTED FOOTNOTES & DISCLOSURES:
Note 4 — Revenue Recognition: During Q3 FY26, the Company modified multi-year enterprise contracts to recognize upfront implementation fees upon provisioning rather than ratably over 36 months, adding $19.4 million to Q3 revenue.
Note 7 — Related Party Transactions: The Company paid $6.8 million in cloud consulting fees to Horizon Labs LLC, an entity 40% owned by a member of the Board of Directors.
Note 9 — Commitments & Contingencies: A former enterprise distributor filed an arbitration demand seeking $45.0 million in damages alleging wrongful termination; management has recorded zero accrual as of September 30, 2026.
Note 11 — Debt Covenants: Under the 2027 Senior Credit Facility, failure to maintain Adjusted EBITDA above $220M trailing twelve months triggers an immediate covenant breach and 250 bps interest step-up.`;

const SAMPLE_CONTRACT = `MASTER SOFTWARE SUBSCRIPTION AGREEMENT (MSA)
Between Apex Data Corp ("Vendor") and Meridian Capital Partners ("Customer")
Effective Date: October 1, 2026

1. FEES & PAYMENT: Annual Subscription Fee is $185,000 USD payable Net 15 days. Late invoices accrue interest at 2.0% per month (24% APR).
2. AUTO-RENEWAL & PRICE ESCALATION: This Agreement automatically renews for successive 24-month terms unless Customer delivers written non-renewal notice at least 120 days prior to expiration. Vendor may increase renewal fees by up to 15% per renewal term without prior consent.
3. LIABILITY CAP: Vendor's aggregate liability under this Agreement shall not exceed the fees paid in the three (3) months preceding the claim ($46,250). Consequential damages are excluded for Vendor, but Customer's indemnification obligations are uncapped.
4. DATA OWNERSHIP & AI TRAINING (Footnote A): Vendor retains a perpetual, irrevocable, royalty-free license to use anonymized Customer inputs and usage telemetry to train and commercialize Vendor's foundational machine learning models.
5. TERMINATION: Customer may not terminate for convenience. Vendor may suspend service immediately with 24 hours notice for any suspected breach of Acceptable Use Policy.
Footnote B — SLA Credit Cap: Service uptime target is 99.5%, with maximum monthly service credits capped at 5% of monthly fees as Customer's sole and exclusive remedy.`;

function parseLocally(text: string): ExtractionResult {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const firstLine = lines[0] || 'Uploaded Document';
  const lower = text.toLowerCase();

  const isEarnings = /earnings release|10-k|ebitda|gaap|revenue recognition|arr:/i.test(text);
  const isContract = !isEarnings && /agreement|indemnif|liability cap|auto-renew|vendor|customer/i.test(text);
  const documentType = isContract
    ? 'Commercial Contract / MSA'
    : /10-k|annual report/i.test(text)
    ? 'Annual Filing (10-K)'
    : 'Earnings Release / Financial Filing';

  const entityMatch = firstLine.match(/^([A-Z0-9][A-Za-z0-9&.,' ]{2,45})/);
  const entityName = entityMatch ? entityMatch[1].replace(/[—–-].*$/, '').trim() : 'Identified Entity';

  // Extract structured financial / numeric rows
  const keyNumbers: KeyNumber[] = [];
  const seenMetrics = new Set<string>();
  const numRegex = /(?:^|[-•*]\s*)([A-Za-z][A-Za-z0-9 &/()%-]{2,48}?):\s*([$(€£]?-?\$?\d[\d,.]*(?:\s?(?:billion|million|thousand|bps|%|USD|M|B|K|days|months))?\)?)(.*)/i;

  for (const line of lines) {
    const m = line.match(numRegex);
    if (m) {
      const metric = m[1].trim();
      const value = m[2].trim();
      const rest = (m[3] || '').trim();
      if (!seenMetrics.has(metric.toLowerCase()) && keyNumbers.length < 18) {
        seenMetrics.add(metric.toLowerCase());
        const changeMatch = rest.match(/((?:up|down|declining|increasing|[+-])\s*\d[\d.]*\s*(?:%|bps)[^.;]*)/i);
        const periodMatch = rest.match(/(Q[1-4]\s*FY\d{2,4}|FY\d{2,4}|20\d{2}|YoY|QoQ|Net\s*\d+\s*days|annual|monthly)/i);
        keyNumbers.push({
          metric,
          value,
          period: periodMatch ? periodMatch[1] : isContract ? 'Contract Term' : 'Current Period',
          change: changeMatch ? changeMatch[1].trim() : '—',
          context: rest.replace(/^[,;.\s-]+/, '').slice(0, 140) || line.slice(0, 140),
        });
      }
    }
  }

  // Fallback currency/percent extraction if document is narrative prose
  if (keyNumbers.length < 3) {
    const proseRegex = /([A-Z][a-zA-Z ]{3,32})\s+(?:is|was|of|reached|totaled|exceed)\s+(\$[\d,.]+(?:\s?(?:million|billion|M|B|USD))?|\d+(?:\.\d+)?%)/g;
    let pm: RegExpExecArray | null;
    while ((pm = proseRegex.exec(text)) !== null && keyNumbers.length < 12) {
      const metric = pm[1].trim();
      if (!seenMetrics.has(metric.toLowerCase())) {
        seenMetrics.add(metric.toLowerCase());
        keyNumbers.push({
          metric,
          value: pm[2].trim(),
          period: 'Extracted',
          change: '—',
          context: text.slice(Math.max(0, pm.index - 20), pm.index + 120).replace(/\s+/g, ' '),
        });
      }
    }
  }

  // Detect Red Flags via financial & legal risk patterns
  const redFlags: RedFlag[] = [];
  const flagRules: { pattern: RegExp; severity: RedFlag['severity']; title: string; explanation: string }[] = [
    {
      pattern: /(?:revenue recognition|modified.*contracts|upfront.*fees|ratably)/i,
      severity: 'High',
      title: 'Accounting / Revenue Recognition Policy Change',
      explanation: 'Pulling forward revenue recognition can artificially inflate near-term growth and distort YoY comparability.',
    },
    {
      pattern: /(?:related party|owned by a member of the board|director|affiliate)/i,
      severity: 'High',
      title: 'Related-Party Transaction Governance Risk',
      explanation: 'Payments to board-affiliated entities warrant scrutiny for arm’s-length pricing and potential conflicts of interest.',
    },
    {
      pattern: /(?:arbitration|lawsuit|litigation|zero accrual|contingenc|breach)/i,
      severity: 'High',
      title: 'Unaccrued Legal / Covenant Exposure',
      explanation: 'Material legal claims with zero balance sheet reserve or tight debt covenants create sudden downside risk.',
    },
    {
      pattern: /(?:auto(?:matically)?[\s-]renew|120 days|15%|price escalation)/i,
      severity: 'High',
      title: 'Aggressive Auto-Renewal & Price Escalation',
      explanation: 'Long notice windows (90-120 days) combined with uncapped or double-digit renewal hikes lock in unfavorable economics.',
    },
    {
      pattern: /(?:liability.*not exceed|three \(3\) months|uncapped.*indemnif)/i,
      severity: 'High',
      title: 'Asymmetric Liability Cap & Uncapped Indemnity',
      explanation: 'Super-low vendor cap (e.g., 3 months fees) paired with uncapped customer liability shifts disproportionate risk.',
    },
    {
      pattern: /(?:train.*machine learning|perpetual.*irrevocable.*license|anonymized customer inputs)/i,
      severity: 'Medium',
      title: 'Broad AI Training / Data Usage Rights',
      explanation: 'Perpetual rights to train commercial AI models on customer data may violate internal confidentiality or compliance rules.',
    },
    {
      pattern: /(?:stock-based compensation|one-time|restructuring|adjusted ebitda)/i,
      severity: 'Medium',
      title: 'Heavy Non-GAAP Add-Backs',
      explanation: 'Large gap between GAAP operating income and Adjusted EBITDA relies heavily on SBC and recurring "one-time" exclusions.',
    },
    {
      pattern: /(?:gross margin.*down|declining from|maturing.*202\d|total debt)/i,
      severity: 'Medium',
      title: 'Margin Compression / Refinancing Overhang',
      explanation: 'Declining gross margin or NDR alongside near-term debt maturities pressures cash flow and valuation multiples.',
    },
    {
      pattern: /(?:may not terminate for convenience|suspend service immediately|2\.0% per month)/i,
      severity: 'Low',
      title: 'Strict Termination & Penalty Terms',
      explanation: 'No termination for convenience and high late-fee interest (24% APR) limit operational flexibility.',
    },
  ];

  for (const rule of flagRules) {
    const matchedLine = lines.find((l) => rule.pattern.test(l));
    if (matchedLine) {
      redFlags.push({
        severity: rule.severity,
        title: rule.title,
        excerpt: matchedLine.slice(0, 220),
        explanation: rule.explanation,
      });
    }
  }

  // Extract Footnotes & Notes
  const footnotes: FootnoteItem[] = [];
  for (const line of lines) {
    const noteMatch = line.match(/^(Note\s+\d+|Footnote\s+[A-Z0-9]+)\s*[—–:-]?\s*([^:—–-]+)?[:—–-]?\s*(.*)$/i);
    if (noteMatch) {
      footnotes.push({
        reference: noteMatch[1].trim(),
        topic: (noteMatch[2] || 'Disclosure').trim(),
        summary: (noteMatch[3] || line).trim(),
      });
    } else if (/footnote|note\s+\d+|disclosure/i.test(line) && footnotes.length < 8) {
      footnotes.push({
        reference: `Ref ${footnotes.length + 1}`,
        topic: 'Inline Disclosure',
        summary: line.slice(0, 240),
      });
    }
  }

  const executiveSummary =
    redFlags.length > 0
      ? `Analyzed ${documentType} for ${entityName}: extracted ${keyNumbers.length} structured metrics, flagged ${redFlags.length} material risk items (${redFlags.filter((f) => f.severity === 'High').length} high severity), and indexed ${footnotes.length} footnotes.`
      : `Extracted ${keyNumbers.length} key figures and ${footnotes.length} footnote disclosures from ${entityName} (${documentType}).`;

  return {
    documentType,
    entityName,
    executiveSummary,
    keyNumbers,
    redFlags,
    footnotes,
  };
}

export const PdfFilingExtractor: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [rawText, setRawText] = useState(SAMPLE_EARNINGS);
  const [fileName, setFileName] = useState('ACME_Q3_FY26_Earnings_Sample.txt');
  const [pageInfo, setPageInfo] = useState<string>('Sample loaded');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractionResult | null>(() => parseLocally(SAMPLE_EARNINGS));
  const [activeTab, setActiveTab] = useState<'numbers' | 'flags' | 'footnotes' | 'json'>('numbers');
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (file: File) => {
    setError(null);
    setLoading(true);
    setFileName(file.name);
    try {
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        const extracted = await extractTextFromPdf(file);
        setRawText(extracted.text);
        setPageInfo(`${extracted.pageCount} PDF page${extracted.pageCount === 1 ? '' : 's'} extracted`);
        await runExtraction(extracted.text);
      } else {
        const text = await file.text();
        setRawText(text);
        setPageInfo(`${(file.size / 1024).toFixed(1)} KB text file`);
        await runExtraction(text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse document');
    } finally {
      setLoading(false);
    }
  };

  const runExtraction = async (inputText = rawText) => {
    if (!inputText.trim()) return;
    setError(null);
    setLoading(true);
    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const raw = await callLLM(aiSettings, {
          jsonMode: true,
          temperature: 0.1,
          systemPrompt:
            'You are a senior financial & legal analyst. Extract key numbers, red flags, and footnotes from the document into strict JSON with schema: {"documentType":string,"entityName":string,"executiveSummary":string,"keyNumbers":[{"metric":string,"value":string,"period":string,"change":string,"context":string}],"redFlags":[{"severity":"High"|"Medium"|"Low","title":string,"excerpt":string,"explanation":string}],"footnotes":[{"reference":string,"topic":string,"summary":string}]}',
          messages: [{ role: 'user', content: inputText.slice(0, 28000) }],
        });
        const parsed = extractJSON<ExtractionResult>(raw);
        setResult(parsed);
      } else {
        setResult(parseLocally(inputText));
      }
    } catch (err) {
      setError(`${err instanceof Error ? err.message : 'AI error'} — fell back to Smart Local parser.`);
      setResult(parseLocally(inputText));
    } finally {
      setLoading(false);
    }
  };

  const handleExportCSV = () => {
    if (!result) return;
    downloadCSV(
      ['Metric', 'Value', 'Period', 'Change', 'Context'],
      result.keyNumbers.map((k) => [k.metric, k.value, k.period, k.change, k.context]),
      `${fileName.replace(/\.[^.]+$/, '')}_metrics.csv`
    );
  };

  const handleCopyMarkdown = async () => {
    if (!result) return;
    const md = [
      `# ${result.entityName} — ${result.documentType}`,
      '',
      result.executiveSummary,
      '',
      '## Key Numbers',
      '| Metric | Value | Period | Change | Context |',
      '| --- | --- | --- | --- | --- |',
      ...result.keyNumbers.map((k) => `| ${k.metric} | ${k.value} | ${k.period} | ${k.change} | ${k.context} |`),
      '',
      '## Red Flags',
      ...result.redFlags.map((f) => `- **[${f.severity}] ${f.title}**: ${f.explanation}`),
    ].join('\n');
    await copyToClipboard(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-emerald-400" />
            1-Click PDF / Filing Extractor
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Drop an earnings release, 10-K, or contract PDF to extract clean JSON/CSV tables, risk red flags, and footnotes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setRawText(SAMPLE_EARNINGS);
              setFileName('ACME_Q3_FY26_Earnings.txt');
              setPageInfo('Sample earnings release');
              setResult(parseLocally(SAMPLE_EARNINGS));
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
          >
            Load Earnings Sample
          </button>
          <button
            onClick={() => {
              setRawText(SAMPLE_CONTRACT);
              setFileName('Apex_MSA_Contract.txt');
              setPageInfo('Sample SaaS MSA');
              setResult(parseLocally(SAMPLE_CONTRACT));
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
          >
            Load Contract Sample
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Dropzone & Text Editor */}
        <div className="lg:col-span-5 space-y-4">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileUpload(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer rounded-2xl border-2 border-dashed border-slate-700/80 hover:border-emerald-500/60 bg-[#111622] p-5 text-center transition-colors"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
            <Upload className="w-7 h-7 text-emerald-400 mx-auto mb-2" />
            <div className="text-sm font-medium text-white">Drop a PDF, 10-K, or Contract here</div>
            <div className="text-xs text-slate-400 mt-1">
              Real browser PDF text extraction via <code className="text-emerald-300">pdf.js</code> • Click to browse
            </div>
            <div className="mt-2.5 inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px] text-slate-300">
              <span className="truncate max-w-[200px]">{fileName}</span>
              <span className="text-slate-500">•</span>
              <span className="text-emerald-400">{pageInfo}</span>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Extracted Document Text
              </span>
              <span className="text-[11px] font-mono text-slate-500">{rawText.length.toLocaleString()} chars</span>
            </div>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={13}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-slate-200 leading-relaxed focus:outline-none focus:border-emerald-500 resize-y"
              placeholder="Paste filing or contract text here..."
            />
            <button
              onClick={() => runExtraction(rawText)}
              disabled={loading || !rawText.trim()}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-emerald-600/20"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {loading ? 'Extracting Tables & Red Flags...' : '1-Click Extract Filing'}
            </button>
            {error && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Right: Structured Results */}
        <div className="lg:col-span-7 space-y-4">
          {result && (
            <>
              {/* Summary Strip */}
              <div className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {result.documentType}
                      </span>
                      <span className="text-sm font-bold text-white">{result.entityName}</span>
                    </div>
                    <p className="text-xs text-slate-300 mt-2 leading-relaxed">{result.executiveSummary}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={handleExportCSV}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    <button
                      onClick={() => downloadJSON(result, `${fileName.replace(/\.[^.]+$/, '')}_extracted.json`)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                    >
                      <FileJson className="w-3.5 h-3.5" /> JSON
                    </button>
                    <button
                      onClick={handleCopyMarkdown}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'MD'}
                    </button>
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                  {[
                    { id: 'numbers', label: 'Key Numbers', count: result.keyNumbers.length, icon: TableIcon },
                    { id: 'flags', label: 'Red Flags', count: result.redFlags.length, icon: AlertTriangle },
                    { id: 'footnotes', label: 'Footnotes', count: result.footnotes.length, icon: BookOpen },
                    { id: 'json', label: 'Raw JSON', count: null, icon: FileJson },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as typeof activeTab)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {tab.label}
                        {tab.count !== null && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-900 text-slate-300">
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tab Body */}
              <div className="rounded-2xl bg-[#111622] border border-slate-800 overflow-hidden">
                {activeTab === 'numbers' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-900/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <th className="py-3 px-4">Metric</th>
                          <th className="py-3 px-4">Value</th>
                          <th className="py-3 px-4">Period</th>
                          <th className="py-3 px-4">Change / Note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-xs">
                        {result.keyNumbers.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-slate-500">
                              No structured numeric lines detected. Try a financial filing or connect an LLM for prose extraction.
                            </td>
                          </tr>
                        ) : (
                          result.keyNumbers.map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-800/30">
                              <td className="py-3 px-4 font-medium text-white">{row.metric}</td>
                              <td className="py-3 px-4 font-mono font-semibold text-emerald-300">{row.value}</td>
                              <td className="py-3 px-4 text-slate-400">{row.period}</td>
                              <td className="py-3 px-4 text-slate-300">
                                {row.change !== '—' && (
                                  <span className="inline-block mr-2 px-1.5 py-0.5 rounded bg-slate-800 font-mono text-[11px] text-cyan-300">
                                    {row.change}
                                  </span>
                                )}
                                <span className="text-slate-400">{row.context}</span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {activeTab === 'flags' && (
                  <div className="p-4 space-y-3">
                    {result.redFlags.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">No major red flags detected.</div>
                    ) : (
                      result.redFlags.map((flag, i) => (
                        <div
                          key={i}
                          className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-white">{flag.title}</span>
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                                flag.severity === 'High'
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  : flag.severity === 'Medium'
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                  : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                              }`}
                            >
                              {flag.severity} Risk
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">{flag.explanation}</p>
                          <blockquote className="text-[11px] font-mono text-slate-400 bg-slate-900/90 border-l-2 border-rose-500/60 pl-3 py-1.5 rounded-r">
                            &ldquo;{flag.excerpt}&rdquo;
                          </blockquote>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {activeTab === 'footnotes' && (
                  <div className="p-4 space-y-3">
                    {result.footnotes.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">No explicit footnotes found.</div>
                    ) : (
                      result.footnotes.map((fn, i) => (
                        <div key={i} className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono font-semibold text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded">
                              {fn.reference}
                            </span>
                            <span className="text-xs font-semibold text-white">{fn.topic}</span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">{fn.summary}</p>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {activeTab === 'json' && (
                  <pre className="p-4 text-xs font-mono text-emerald-200 overflow-x-auto max-h-[500px] bg-slate-950">
                    {JSON.stringify(result, null, 2)}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
