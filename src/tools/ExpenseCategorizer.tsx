import React, { useState, useMemo, useRef } from 'react';
import Papa from 'papaparse';
import {
  Receipt,
  Upload,
  AlertTriangle,
  Download,
  Camera,
  TrendingDown,
  TrendingUp,
  Layers,
  Filter,
  Loader2,
  Plus,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, fileToBase64, isRemoteAIEnabled } from '../lib/ai';
import { downloadCSV } from '../lib/export';

interface Transaction {
  id: string;
  date: string;
  description: string;
  amount: number; // negative = expense, positive = income
  category: string;
  anomaly?: string;
}

const CATEGORIES = [
  'Dining & Coffee',
  'Groceries',
  'SaaS & Subscriptions',
  'Travel & Transit',
  'Utilities & Rent',
  'Shopping',
  'Health & Fitness',
  'Income & Transfers',
  'Other',
];

const CATEGORY_COLORS: Record<string, string> = {
  'Dining & Coffee': '#f59e0b',
  Groceries: '#10b981',
  'SaaS & Subscriptions': '#6366f1',
  'Travel & Transit': '#06b6d4',
  'Utilities & Rent': '#8b5cf6',
  Shopping: '#ec4899',
  'Health & Fitness': '#14b8a6',
  'Income & Transfers': '#22c55e',
  Other: '#64748b',
};

const SAMPLE_CSV = `Date,Description,Amount
2026-10-01,ACME PAYROLL DIRECT DEPOSIT,5400.00
2026-10-01,OAKWOOD APARTMENTS RENT,-1850.00
2026-10-02,TRADER JOES #104,-94.35
2026-10-02,BLUE BOTTLE COFFEE,-6.75
2026-10-03,OPENAI CHATGPT PLUS,-20.00
2026-10-03,OPENAI CHATGPT PLUS,-20.00
2026-10-04,UBER TRIP DOWNTOWN,-24.80
2026-10-05,WHOLE FOODS MARKET,-118.60
2026-10-06,NOTION LABS INC,-10.00
2026-10-07,SWEETGREEN LUNCH,-18.45
2026-10-08,DELTA AIR LINES FLIGHT,-685.00
2026-10-09,AMAZON MKTPLACE PMTS,-64.20
2026-10-10,EQUINOX GYM MEMBERSHIP,-210.00
2026-10-11,SPOTIFY USA,-11.99
2026-10-12,CONED ELECTRIC UTILITY,-132.40
2026-10-13,NOBU RESTAURANT DINNER,-342.00
2026-10-14,UBER EATS DELIVERY,-41.50
2026-10-15,ADOBE CREATIVE CLOUD,-59.99
2026-10-16,TRADER JOES #104,-82.10
2026-10-17,UNKNOWN INTL POS CHARGE #9921,-489.00
2026-10-18,STARBUCKS STORE 412,-7.40`;

function classifyDescription(desc: string, amount: number): string {
  if (amount > 0) return 'Income & Transfers';
  const d = desc.toLowerCase();
  if (/coffee|starbucks|blue bottle|sweetgreen|restaurant|nobu|uber eats|doordash|cafe|pizza|burger|chipotle|dining/.test(d)) return 'Dining & Coffee';
  if (/trader joe|whole foods|kroger|safeway|costco|market|grocery|aldi|instacart/.test(d)) return 'Groceries';
  if (/openai|chatgpt|notion|spotify|netflix|adobe|vercel|github|aws|apple\.com|icloud|figma|slack|cursor|anthropic/.test(d)) return 'SaaS & Subscriptions';
  if (/uber|lyft|delta|united|american air|airbnb|hotel|shell|chevron|metro|transit|flight|parking/.test(d)) return 'Travel & Transit';
  if (/rent|apartment|electric|coned|water|internet|comcast|verizon|at&t|utility|pg&e/.test(d)) return 'Utilities & Rent';
  if (/amazon|target|walmart|apple store|nike|zara|best buy|mktplace/.test(d)) return 'Shopping';
  if (/gym|equinox|cvs|walgreens|pharmacy|doctor|dental|fitness|peloton/.test(d)) return 'Health & Fitness';
  return 'Other';
}

function detectAnomalies(txns: Transaction[]): Transaction[] {
  // Compute duplicate signature & category averages
  const seen = new Map<string, number>();
  const catAmounts = new Map<string, number[]>();

  for (const t of txns) {
    const key = `${t.date}|${t.description.toLowerCase().trim()}|${t.amount.toFixed(2)}`;
    seen.set(key, (seen.get(key) || 0) + 1);
    if (t.amount < 0) {
      const arr = catAmounts.get(t.category) || [];
      arr.push(Math.abs(t.amount));
      catAmounts.set(t.category, arr);
    }
  }

  return txns.map((t) => {
    const reasons: string[] = [];
    const key = `${t.date}|${t.description.toLowerCase().trim()}|${t.amount.toFixed(2)}`;
    if ((seen.get(key) || 0) > 1) {
      reasons.push('Possible duplicate charge (same date, merchant & amount)');
    }
    if (/unknown|intl pos|unrecognized|wire/i.test(t.description)) {
      reasons.push('Unrecognized / international POS descriptor');
    }
    if (t.amount < 0 && t.category !== 'Utilities & Rent') {
      const vals = catAmounts.get(t.category) || [];
      if (vals.length >= 3) {
        const sorted = [...vals].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        if (Math.abs(t.amount) > median * 3.2 && Math.abs(t.amount) > 150) {
          reasons.push(`Spike: ${(Math.abs(t.amount) / Math.max(median, 1)).toFixed(1)}x above ${t.category} median ($${median.toFixed(0)})`);
        }
      }
    }
    return { ...t, anomaly: reasons.length > 0 ? reasons.join(' • ') : undefined };
  });
}

function parseBankCsv(csvText: string): Transaction[] {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });

  const rows: Transaction[] = [];
  parsed.data.forEach((row, idx) => {
    const keys = Object.keys(row);
    const dateKey = keys.find((k) => /date|posted|time/i.test(k)) || keys[0];
    const descKey = keys.find((k) => /desc|merchant|memo|name|payee/i.test(k)) || keys[1];
    const amtKey = keys.find((k) => /amount|total|usd|value|debit/i.test(k)) || keys[2];

    const rawAmt = String(row[amtKey] || '0').replace(/[$,\s]/g, '');
    const amount = parseFloat(rawAmt);
    if (Number.isNaN(amount)) return;

    const description = String(row[descKey] || 'Transaction').trim();
    const date = String(row[dateKey] || new Date().toISOString().slice(0, 10)).trim();
    const category = classifyDescription(description, amount);
    rows.push({
      id: `tx-${idx}-${Date.now()}`,
      date,
      description,
      amount,
      category,
    });
  });

  return detectAnomalies(rows);
}

export const ExpenseCategorizer: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [transactions, setTransactions] = useState<Transaction[]>(() => parseBankCsv(SAMPLE_CSV));
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [parsingReceipt, setParsingReceipt] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  const stats = useMemo(() => {
    const income = transactions.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const spend = transactions.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
    const anomalyCount = transactions.filter((t) => t.anomaly).length;
    const byCategory = new Map<string, number>();
    for (const t of transactions) {
      if (t.amount < 0) {
        byCategory.set(t.category, (byCategory.get(t.category) || 0) + Math.abs(t.amount));
      }
    }
    const breakdown = Array.from(byCategory.entries())
      .map(([category, total]) => ({
        category,
        total,
        pct: spend > 0 ? (total / spend) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total);
    return { income, spend, net: income - spend, anomalyCount, breakdown };
  }, [transactions]);

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      if (selectedCategory !== 'ALL' && t.category !== selectedCategory) return false;
      if (onlyAnomalies && !t.anomaly) return false;
      return true;
    });
  }, [transactions, selectedCategory, onlyAnomalies]);

  const handleCsvUpload = async (file: File) => {
    const text = await file.text();
    const parsed = parseBankCsv(text);
    setTransactions(parsed);
    setStatusMsg(`Loaded ${parsed.length} transactions from ${file.name}`);
  };

  const handleReceiptUpload = async (file: File) => {
    setParsingReceipt(true);
    setStatusMsg(null);
    const url = URL.createObjectURL(file);
    setReceiptPreview(url);

    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const { base64, mime } = await fileToBase64(file);
        const raw = await callLLM(aiSettings, {
          jsonMode: true,
          temperature: 0.1,
          imageBase64: base64,
          imageMime: mime,
          systemPrompt: `Extract receipt merchant, date (YYYY-MM-DD), total amount (negative number for expense), and best category from [${CATEGORIES.join(', ')}]. Return strict JSON: {"date":string,"description":string,"amount":number,"category":string}`,
          messages: [{ role: 'user', content: 'Extract this receipt into structured expense JSON.' }],
        });
        const item = extractJSON<{ date: string; description: string; amount: number; category: string }>(raw);
        const nextTxn: Transaction = {
          id: `rcpt-${Date.now()}`,
          date: item.date || new Date().toISOString().slice(0, 10),
          description: `[Receipt] ${item.description || file.name}`,
          amount: item.amount > 0 ? -Math.abs(item.amount) : item.amount,
          category: CATEGORIES.includes(item.category) ? item.category : classifyDescription(item.description || file.name, -1),
        };
        setTransactions((prev) => detectAnomalies([nextTxn, ...prev]));
        setStatusMsg(`AI Vision extracted receipt: ${nextTxn.description} ($${Math.abs(nextTxn.amount).toFixed(2)})`);
      } else {
        // Smart local receipt filename/heuristic addition + prompt user to verify inline
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        const amtMatch = cleanName.match(/(\d+(?:\.\d{1,2})?)/);
        const guessedAmt = amtMatch ? -Math.abs(parseFloat(amtMatch[1])) : -28.5;
        const nextTxn: Transaction = {
          id: `rcpt-${Date.now()}`,
          date: new Date().toISOString().slice(0, 10),
          description: `[Receipt Photo] ${cleanName || 'Uploaded Receipt'}`,
          amount: guessedAmt,
          category: classifyDescription(cleanName, guessedAmt),
        };
        setTransactions((prev) => detectAnomalies([nextTxn, ...prev]));
        setStatusMsg('Receipt staged locally (connect Gemini/OpenAI Vision in Settings for automatic OCR amount reading).');
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Receipt parsing error');
    } finally {
      setParsingReceipt(false);
    }
  };

  const updateCategory = (id: string, category: string) => {
    setTransactions((prev) => detectAnomalies(prev.map((t) => (t.id === id ? { ...t, category } : t))));
  };

  const addQuickExpense = () => {
    const newTx: Transaction = {
      id: `manual-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      description: 'New Expense Item',
      amount: -45.0,
      category: 'Dining & Coffee',
    };
    setTransactions((prev) => detectAnomalies([newTx, ...prev]));
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-amber-400" />
            Personal Expense & Receipt Categorizer
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Upload a bank statement CSV or receipt photos to auto-tag categories, spot duplicate/spike anomalies, and export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleCsvUpload(f);
            }}
          />
          <input
            ref={receiptInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleReceiptUpload(f);
            }}
          />
          <button
            onClick={() => csvInputRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" /> Upload Bank CSV
          </button>
          <button
            onClick={() => receiptInputRef.current?.click()}
            disabled={parsingReceipt}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            {parsingReceipt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
            Scan Receipt Photo
          </button>
          <button
            onClick={() =>
              downloadCSV(
                ['Date', 'Description', 'Amount', 'Category', 'Anomaly'],
                transactions.map((t) => [t.date, t.description, t.amount.toFixed(2), t.category, t.anomaly || '']),
                'categorized_expenses.csv'
              )
            }
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center justify-between">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg(null)} className="text-amber-400 hover:text-white">✕</button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-rose-400" /> Total Outflow
          </div>
          <div className="text-2xl font-bold font-mono text-white mt-1">
            ${stats.spend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Total Inflow
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-300 mt-1">
            +${stats.income.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-cyan-400" /> Net Cashflow
          </div>
          <div className={`text-2xl font-bold font-mono mt-1 ${stats.net >= 0 ? 'text-cyan-300' : 'text-rose-300'}`}>
            {stats.net >= 0 ? '+' : '-'}${Math.abs(stats.net).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Flagged Anomalies
          </div>
          <div className="text-2xl font-bold font-mono text-amber-300 mt-1">{stats.anomalyCount}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Category Breakdown + Receipt Preview */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Spending by Category</h2>
              {selectedCategory !== 'ALL' && (
                <button
                  onClick={() => setSelectedCategory('ALL')}
                  className="text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  Reset filter
                </button>
              )}
            </div>
            <div className="space-y-3">
              {stats.breakdown.map((b) => {
                const color = CATEGORY_COLORS[b.category] || '#64748b';
                const active = selectedCategory === b.category;
                return (
                  <button
                    key={b.category}
                    onClick={() => setSelectedCategory(active ? 'ALL' : b.category)}
                    className={`w-full text-left p-2 rounded-xl transition-colors ${
                      active ? 'bg-slate-800/80 ring-1 ring-amber-500/40' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-200 flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                        {b.category}
                      </span>
                      <span className="font-mono text-slate-300">
                        ${b.total.toFixed(2)} <span className="text-slate-500">({b.pct.toFixed(0)}%)</span>
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${Math.min(100, b.pct)}%`, backgroundColor: color }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {receiptPreview && (
            <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-300">Latest Receipt Preview</div>
              <img src={receiptPreview} alt="Receipt preview" className="w-full max-h-56 object-contain rounded-xl bg-slate-950" />
            </div>
          )}
        </div>

        {/* Right: Transactions Ledger */}
        <div className="lg:col-span-8 rounded-2xl bg-[#111622] border border-slate-800 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-xs font-semibold text-white">
                Transactions ({filtered.length})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setOnlyAnomalies((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
                  onlyAnomalies
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" /> Anomalies Only ({stats.anomalyCount})
              </button>
              <button
                onClick={addQuickExpense}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Row
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#111622] z-10 border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Merchant / Description</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((tx) => (
                  <tr key={tx.id} className={tx.anomaly ? 'bg-amber-500/[0.04] hover:bg-amber-500/[0.08]' : 'hover:bg-slate-800/30'}>
                    <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">{tx.date}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-100">{tx.description}</div>
                      {tx.anomaly && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-md">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          {tx.anomaly}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <select
                        value={tx.category}
                        onChange={(e) => updateCategory(tx.id, e.target.value)}
                        className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-semibold whitespace-nowrap ${
                        tx.amount >= 0 ? 'text-emerald-400' : 'text-slate-100'
                      }`}
                    >
                      {tx.amount >= 0 ? '+' : '-'}${Math.abs(tx.amount).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
