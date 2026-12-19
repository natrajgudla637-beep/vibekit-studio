import React, { useState } from 'react';
import {
  Database,
  Table2,
  Sparkles,
  Copy,
  Check,
  Loader2,
  Lightbulb,
  AlertCircle,
  Play,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, isRemoteAIEnabled } from '../lib/ai';
import { copyToClipboard } from '../lib/export';

type TargetMode = 'sql' | 'excel';

interface QueryOutput {
  code: string;
  dialectOrPlatform: string;
  explanation: string[];
  caveats: string[];
  samplePreview?: { columns: string[]; rows: (string | number)[][] };
}

const SAMPLE_SQL_SCHEMA = `CREATE TABLE customers (
  customer_id INT PRIMARY KEY,
  company_name VARCHAR(120),
  segment VARCHAR(40), -- 'Enterprise', 'Mid-Market', 'SMB'
  signup_date DATE
);

CREATE TABLE invoices (
  invoice_id INT PRIMARY KEY,
  customer_id INT REFERENCES customers(customer_id),
  amount_usd DECIMAL(12,2),
  status VARCHAR(20), -- 'paid', 'open', 'overdue'
  issued_at DATE
);`;

const SAMPLE_EXCEL_SCHEMA = `Sheet: Revenue_Tracker
Column A: Date (2026-01-01 to 2026-12-31)
Column B: Account_Name
Column C: Region ("North America", "EMEA", "APAC")
Column D: Plan_Tier ("Enterprise", "Pro", "Starter")
Column E: MRR_USD (numeric)
Column F: Status ("Active", "Churned")`;

const QUICK_SQL_PROMPTS = [
  'Top 5 Enterprise customers by total paid revenue in 2026',
  'Monthly revenue growth rate (MoM %) for paid invoices',
  'Customers with overdue invoices totaling more than $10,000',
];

const QUICK_EXCEL_PROMPTS = [
  'Total Active MRR for Enterprise accounts in North America',
  'Lookup the Plan_Tier for a specific Account_Name in cell H2 (return "Not Found" if missing)',
  'Average MRR per Active account and Churn Rate percentage',
];

function extractSchemaMeta(schema: string) {
  const tables: { name: string; columns: string[] }[] = [];
  const tableRegex = /CREATE\s+TABLE\s+(\w+)\s*\(([\s\S]*?)\);/gi;
  let m: RegExpExecArray | null;
  while ((m = tableRegex.exec(schema)) !== null) {
    const cols = m[2]
      .split('\n')
      .map((l) => l.trim().replace(/--.*$/, '').trim())
      .filter((l) => l && !/^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|INDEX)/i.test(l))
      .map((l) => l.split(/\s+/)[0].replace(/[^a-zA-Z0-9_]/g, ''))
      .filter(Boolean);
    tables.push({ name: m[1], columns: cols });
  }
  return tables;
}

function generateLocally(mode: TargetMode, dialect: string, schema: string, question: string): QueryOutput {
  const q = question.toLowerCase();

  if (mode === 'sql') {
    const tables = extractSchemaMeta(schema);
    const t1 = tables[0]?.name || 'customers';
    const t2 = tables[1]?.name || tables[0]?.name || 'invoices';
    const hasTwo = tables.length >= 2;
    const limitMatch = q.match(/top\s+(\d+)|limit\s+(\d+)/i);
    const limit = limitMatch ? Number(limitMatch[1] || limitMatch[2]) : 10;

    if (/mom|month|growth|trend/i.test(q)) {
      const dateTrunc = dialect === 'MySQL' ? "DATE_FORMAT(issued_at, '%Y-%m-01')" : dialect === 'SQLite' ? "strftime('%Y-%m', issued_at)" : "DATE_TRUNC('month', issued_at)";
      return {
        dialectOrPlatform: dialect,
        code: `WITH monthly_rev AS (\n  SELECT\n    ${dateTrunc} AS month,\n    SUM(amount_usd) AS revenue\n  FROM ${t2}\n  WHERE status = 'paid'\n  GROUP BY 1\n)\nSELECT\n  month,\n  revenue,\n  LAG(revenue) OVER (ORDER BY month) AS prev_month_revenue,\n  ROUND(\n    100.0 * (revenue - LAG(revenue) OVER (ORDER BY month))\n    / NULLIF(LAG(revenue) OVER (ORDER BY month), 0),\n    2\n  ) AS mom_growth_pct\nFROM monthly_rev\nORDER BY month;`,
        explanation: [
          `Aggregates paid invoice totals per calendar month using a CTE (monthly_rev) tailored for ${dialect}.`,
          'Uses the LAG() window function to align each month with the preceding month.',
          'Protects against division-by-zero errors using NULLIF(..., 0).',
        ],
        caveats: [
          'Verify that issued_at is indexed if querying multi-year invoice tables.',
          'Gaps in calendar months will cause LAG() to compare non-adjacent months unless joined to a date spine.',
        ],
        samplePreview: {
          columns: ['month', 'revenue', 'prev_month_revenue', 'mom_growth_pct'],
          rows: [
            ['2026-07', 142500, 128000, '11.33%'],
            ['2026-08', 158900, 142500, '11.51%'],
            ['2026-09', 176400, 158900, '11.01%'],
          ],
        },
      };
    }

    if (/overdue|more than|greater than|>\s*\$?\d+/i.test(q)) {
      const amtMatch = q.match(/\$?([\d,]+)/);
      const threshold = amtMatch ? amtMatch[1].replace(/,/g, '') : '10000';
      return {
        dialectOrPlatform: dialect,
        code: `SELECT\n  c.customer_id,\n  c.company_name,\n  c.segment,\n  COUNT(i.invoice_id) AS overdue_count,\n  SUM(i.amount_usd) AS total_overdue_usd\nFROM ${t1} c\nJOIN ${t2} i ON c.customer_id = i.customer_id\nWHERE i.status = 'overdue'\nGROUP BY c.customer_id, c.company_name, c.segment\nHAVING SUM(i.amount_usd) > ${threshold}\nORDER BY total_overdue_usd DESC;`,
        explanation: [
          `Joins ${t1} and ${t2} on customer_id and filters exclusively for overdue invoices.`,
          `Uses HAVING SUM(i.amount_usd) > ${threshold} to filter post-aggregation totals.`,
          'Sorts highest risk exposure first.',
        ],
        caveats: ['Ensure amount_usd is stored in consistent currency (USD) before summing.'],
        samplePreview: {
          columns: ['company_name', 'segment', 'overdue_count', 'total_overdue_usd'],
          rows: [
            ['Helios Logistics', 'Enterprise', 2, '$28,400'],
            ['Northstar Bio', 'Mid-Market', 3, '$14,950'],
          ],
        },
      };
    }

    const segmentFilter = /enterprise/i.test(q) ? "  AND c.segment = 'Enterprise'\n" : '';
    const yearMatch = q.match(/20\d{2}/);
    const yearFilter = yearMatch ? `  AND i.issued_at >= '${yearMatch[0]}-01-01' AND i.issued_at < '${Number(yearMatch[0]) + 1}-01-01'\n` : '';
    return {
      dialectOrPlatform: dialect,
      code: hasTwo
        ? `SELECT\n  c.customer_id,\n  c.company_name,\n  c.segment,\n  COUNT(i.invoice_id) AS invoice_count,\n  SUM(i.amount_usd) AS total_revenue_usd\nFROM ${t1} c\nINNER JOIN ${t2} i\n  ON c.customer_id = i.customer_id\nWHERE i.status = 'paid'\n${segmentFilter}${yearFilter}GROUP BY c.customer_id, c.company_name, c.segment\nORDER BY total_revenue_usd DESC\nLIMIT ${limit};`
        : `SELECT *\nFROM ${t1}\nORDER BY 1 DESC\nLIMIT ${limit};`,
      explanation: [
        `Joins ${t1} and ${t2} to link customer attributes with paid invoice amounts.`,
        segmentFilter ? 'Applies segment filter for Enterprise accounts.' : 'Aggregates across all customer segments.',
        `Orders by total_revenue_usd descending and caps output to the top ${limit} rows.`,
      ],
      caveats: [
        'Use LEFT JOIN instead of INNER JOIN if you also want customers with $0 revenue included.',
        'Range date predicates (>= start AND < next_year) stay index-friendly unlike YEAR(issued_at).',
      ],
      samplePreview: {
        columns: ['company_name', 'segment', 'invoice_count', 'total_revenue_usd'],
        rows: [
          ['Meridian Capital', 'Enterprise', 12, '$240,000'],
          ['Vanguard Cloud', 'Enterprise', 9, '$189,500'],
          ['Atlas Robotics', 'Enterprise', 8, '$152,000'],
        ],
      },
    };
  }

  // Excel / Google Sheets mode
  if (/lookup|find|match|h2/i.test(q)) {
    return {
      dialectOrPlatform: dialect,
      code: `=XLOOKUP(H2, Revenue_Tracker!B:B, Revenue_Tracker!D:D, "Not Found", 0)`,
      explanation: [
        'Searches Account_Name (Column B) for the exact value in cell H2 (match_mode = 0).',
        'Returns the corresponding Plan_Tier from Column D.',
        'Gracefully returns "Not Found" instead of #N/A if the account does not exist.',
      ],
      caveats: [
        'For Excel 2019 or older without XLOOKUP, use: =IFERROR(INDEX(D:D, MATCH(H2, B:B, 0)), "Not Found").',
        'Ensure no leading/trailing spaces in Column B (wrap with TRIM if needed).',
      ],
      samplePreview: {
        columns: ['Lookup Input (H2)', 'Formula Output'],
        rows: [
          ['Meridian Capital', 'Enterprise'],
          ['Unknown Corp', 'Not Found'],
        ],
      },
    };
  }

  if (/average|churn/i.test(q)) {
    return {
      dialectOrPlatform: dialect,
      code: `// Average MRR (Active Accounts):\n=AVERAGEIFS(E2:E1000, F2:F1000, "Active")\n\n// Account Churn Rate (%):\n=COUNTIF(F2:F1000, "Churned") / COUNTA(F2:F1000)`,
      explanation: [
        'AVERAGEIFS computes the mean MRR_USD (Column E) strictly where Status (Column F) equals "Active".',
        'COUNTIF / COUNTA calculates the percentage of rows marked "Churned" out of all populated accounts.',
      ],
      caveats: ['Format the Churn Rate cell as Percentage (0.0%) and exclude header row F1 from the range.'],
      samplePreview: {
        columns: ['Metric', 'Evaluated Result'],
        rows: [
          ['Average Active MRR', '$6,420.00'],
          ['Account Churn Rate', '8.4%'],
        ],
      },
    };
  }

  return {
    dialectOrPlatform: dialect,
    code: `=SUMIFS(E2:E1000, F2:F1000, "Active", D2:D1000, "Enterprise", C2:C1000, "North America")`,
    explanation: [
      'Sums MRR_USD (Column E) across rows matching all three criteria simultaneously.',
      'Filters Status = "Active" (Col F), Plan_Tier = "Enterprise" (Col D), and Region = "North America" (Col C).',
    ],
    caveats: [
      'All ranges in SUMIFS must have identical row counts (e.g., 2:1000).',
      'String matching in Excel/Sheets is case-insensitive.',
    ],
    samplePreview: {
      columns: ['Region', 'Tier', 'Status', 'SUMIFS Result'],
      rows: [['North America', 'Enterprise', 'Active', '$184,500']],
    },
  };
}

export const SqlExcelHelper: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [mode, setMode] = useState<TargetMode>('sql');
  const [dialect, setDialect] = useState('PostgreSQL');
  const [schema, setSchema] = useState(SAMPLE_SQL_SCHEMA);
  const [question, setQuestion] = useState(QUICK_SQL_PROMPTS[0]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [output, setOutput] = useState<QueryOutput>(() =>
    generateLocally('sql', 'PostgreSQL', SAMPLE_SQL_SCHEMA, QUICK_SQL_PROMPTS[0])
  );

  const switchMode = (next: TargetMode) => {
    setMode(next);
    const nextDialect = next === 'sql' ? 'PostgreSQL' : 'Excel 365 / Google Sheets';
    const nextSchema = next === 'sql' ? SAMPLE_SQL_SCHEMA : SAMPLE_EXCEL_SCHEMA;
    const nextPrompt = next === 'sql' ? QUICK_SQL_PROMPTS[0] : QUICK_EXCEL_PROMPTS[0];
    setDialect(nextDialect);
    setSchema(nextSchema);
    setQuestion(nextPrompt);
    setOutput(generateLocally(next, nextDialect, nextSchema, nextPrompt));
  };

  const handleGenerate = async (qOverride?: string) => {
    const qText = qOverride ?? question;
    if (!qText.trim()) return;
    setLoading(true);
    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const raw = await callLLM(aiSettings, {
          jsonMode: true,
          temperature: 0.1,
          systemPrompt: `You are an expert ${mode === 'sql' ? `${dialect} SQL` : dialect} engineer. Given a schema/spreadsheet description and a plain-English question, output strict JSON: {"code":string,"dialectOrPlatform":string,"explanation":string[],"caveats":string[],"samplePreview":{"columns":string[],"rows":(string|number)[][]}}`,
          messages: [
            { role: 'user', content: `Schema/Columns:\n${schema}\n\nQuestion:\n${qText}` },
          ],
        });
        setOutput(extractJSON<QueryOutput>(raw));
      } else {
        setOutput(generateLocally(mode, dialect, schema, qText));
      }
    } catch {
      setOutput(generateLocally(mode, dialect, schema, qText));
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    await copyToClipboard(output.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const dialects = mode === 'sql' ? ['PostgreSQL', 'BigQuery', 'Snowflake', 'MySQL', 'SQLite'] : ['Excel 365 / Google Sheets', 'Legacy Excel (2019)', 'Google Sheets QUERY()'];

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            {mode === 'sql' ? <Database className="w-5 h-5 text-cyan-400" /> : <Table2 className="w-5 h-5 text-emerald-400" />}
            Natural Language to SQL / Excel Formula Helper
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Paste your table schema or spreadsheet columns, ask in plain English, and get exact queries/formulas with live preview.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-1 self-start">
          <button
            onClick={() => switchMode('sql')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              mode === 'sql' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Database className="w-3.5 h-3.5" /> SQL Query
          </button>
          <button
            onClick={() => switchMode('excel')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              mode === 'excel' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" /> Excel / Sheets
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Inputs */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {mode === 'sql' ? 'Table Schema (DDL / Columns)' : 'Spreadsheet Columns'}
              </label>
              <select
                value={dialect}
                onChange={(e) => setDialect(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                {dialects.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <textarea
              value={schema}
              onChange={(e) => setSchema(e.target.value)}
              rows={10}
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-cyan-100 leading-relaxed focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ask in Plain English
            </label>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={3}
              placeholder="e.g. Monthly revenue growth rate for paid invoices..."
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-sm text-white focus:outline-none focus:border-cyan-500"
            />

            <div className="flex flex-wrap gap-1.5">
              {(mode === 'sql' ? QUICK_SQL_PROMPTS : QUICK_EXCEL_PROMPTS).map((chip) => (
                <button
                  key={chip}
                  onClick={() => {
                    setQuestion(chip);
                    handleGenerate(chip);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-left transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>

            <button
              onClick={() => handleGenerate()}
              disabled={loading || !question.trim()}
              className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-cyan-600/20"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Generate {mode === 'sql' ? 'SQL Query' : 'Excel Formula'}
            </button>
          </div>
        </div>

        {/* Right Output */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/60 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-white">Generated Output</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                  {output.dialectOrPlatform}
                </span>
              </div>
              <button
                onClick={handleCopy}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white flex items-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
            </div>
            <pre className="p-4 text-xs sm:text-sm font-mono text-cyan-200 bg-slate-950 overflow-x-auto leading-relaxed">
              {output.code}
            </pre>
          </div>

          {/* Step-by-step Explanation & Caveats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2.5">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-amber-400" /> How It Works
              </div>
              <ul className="space-y-2 text-xs text-slate-300">
                {output.explanation.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-cyan-400 font-mono text-[11px] mt-0.5">{i + 1}.</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2.5">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-rose-400" /> Edge Cases & Tips
              </div>
              <ul className="space-y-2 text-xs text-slate-300">
                {output.caveats.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-rose-400 mt-0.5">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Sample Sandbox Preview */}
          {output.samplePreview && (
            <div className="rounded-2xl bg-[#111622] border border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/50 flex items-center gap-2 text-xs font-semibold text-slate-300">
                <Play className="w-3.5 h-3.5 text-emerald-400" /> Simulated Output Preview
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                      {output.samplePreview.columns.map((c) => (
                        <th key={c} className="py-2.5 px-4">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {output.samplePreview.rows.map((r, ri) => (
                      <tr key={ri} className="hover:bg-slate-800/30">
                        {r.map((cell, ci) => (
                          <td key={ci} className="py-2.5 px-4 font-mono text-slate-200">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
