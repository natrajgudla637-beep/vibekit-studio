import React, { useState, useMemo } from 'react';
import {
  SlidersHorizontal,
  TrendingUp,
  Grid3X3,
  CheckSquare,
  Wand2,
  Download,
  Loader2,
  Flame,
  Plus,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, isRemoteAIEnabled } from '../lib/ai';
import { downloadBlob } from '../lib/export';

type SimTab = 'compound' | 'valuation' | 'habits' | 'builder';

interface HabitItem {
  id: string;
  name: string;
  days: boolean[]; // 14-day rolling window
}

const DEFAULT_HABITS: HabitItem[] = [
  { id: 'h1', name: 'Deep Work (90 min before 11am)', days: [true, true, true, false, true, true, true, true, true, false, true, true, true, true] },
  { id: 'h2', name: 'Read 20 pages / Market Memo', days: [true, false, true, true, true, false, true, true, true, true, true, true, false, true] },
  { id: 'h3', name: 'Strength / 10k Steps', days: [true, true, false, true, true, true, false, true, true, true, false, true, true, true] },
  { id: 'h4', name: 'Ship 1 Micro-Feature or Note', days: [false, true, true, true, true, true, true, false, true, true, true, true, true, true] },
];

function buildLocalWidgetHtml(prompt: string): string {
  const safeTitle = prompt.replace(/[<>]/g, '').slice(0, 60) || 'SaaS Runway & Burn Simulator';
  const isMortgage = /mortgage|loan|home|emi|rent/i.test(prompt);

  if (isMortgage) {
    return `<!doctype html>
<html><head><meta charset="utf-8"><style>
body{margin:0;padding:24px;font-family:Inter,system-ui,sans-serif;background:#0b0e14;color:#e2e8f0}
.card{max-width:640px;margin:0 auto;background:#111622;border:1px solid #1e293b;border-radius:16px;padding:24px}
h2{margin:0 0 16px;font-size:18px;color:#5eead4}
.row{margin-bottom:14px} label{display:flex;justify-content:space-between;font-size:13px;color:#cbd5e1;margin-bottom:6px}
input[type=range]{width:100%;accent-color:#14b8a6}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}
.kpi{background:#090d16;border:1px solid #1e293b;border-radius:12px;padding:14px}
.kpi small{color:#94a3b8;font-size:11px;display:block} .kpi strong{font-size:22px;color:#fff;font-family:monospace}
</style></head><body>
<div class="card"><h2>${safeTitle}</h2>
<div class="row"><label>Loan Amount <span id="pVal">$400,000</span></label><input id="p" type="range" min="50000" max="1500000" step="10000" value="400000"></div>
<div class="row"><label>Annual Interest Rate <span id="rVal">6.5%</span></label><input id="r" type="range" min="2" max="12" step="0.1" value="6.5"></div>
<div class="row"><label>Term (Years) <span id="yVal">30 yrs</span></label><input id="y" type="range" min="5" max="30" step="1" value="30"></div>
<div class="grid"><div class="kpi"><small>Monthly Payment (P&I)</small><strong id="pmt">$0</strong></div><div class="kpi"><small>Total Interest Paid</small><strong id="int">$0</strong></div></div></div>
<script>
const p=document.getElementById('p'),r=document.getElementById('r'),y=document.getElementById('y');
function calc(){
  const P=+p.value, rate=+r.value/100/12, n=+y.value*12;
  const M=P*(rate*Math.pow(1+rate,n))/(Math.pow(1+rate,n)-1);
  document.getElementById('pVal').textContent='$'+P.toLocaleString();
  document.getElementById('rVal').textContent=(+r.value).toFixed(1)+'%';
  document.getElementById('yVal').textContent=y.value+' yrs';
  document.getElementById('pmt').textContent='$'+Math.round(M).toLocaleString();
  document.getElementById('int').textContent='$'+Math.round(M*n-P).toLocaleString();
}
[p,r,y].forEach(el=>el.addEventListener('input',calc)); calc();
</script></body></html>`;
  }

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
body{margin:0;padding:24px;font-family:Inter,system-ui,sans-serif;background:#0b0e14;color:#e2e8f0}
.card{max-width:640px;margin:0 auto;background:#111622;border:1px solid #1e293b;border-radius:16px;padding:24px}
h2{margin:0 0 16px;font-size:18px;color:#5eead4}
.row{margin-bottom:14px} label{display:flex;justify-content:space-between;font-size:13px;color:#cbd5e1;margin-bottom:6px}
input[type=range]{width:100%;accent-color:#14b8a6}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:18px}
.kpi{background:#090d16;border:1px solid #1e293b;border-radius:12px;padding:12px}
.kpi small{color:#94a3b8;font-size:11px;display:block} .kpi strong{font-size:20px;color:#fff;font-family:monospace}
.bar{height:10px;border-radius:99px;background:#1e293b;margin-top:16px;overflow:hidden}
.fill{height:100%;background:linear-gradient(90deg,#14b8a6,#6366f1);transition:width .2s}
</style></head><body>
<div class="card"><h2>${safeTitle}</h2>
<div class="row"><label>Cash on Hand <span id="cashV">$1,200,000</span></label><input id="cash" type="range" min="100000" max="5000000" step="50000" value="1200000"></div>
<div class="row"><label>Monthly Gross Burn <span id="burnV">$85,000</span></label><input id="burn" type="range" min="10000" max="300000" step="5000" value="85000"></div>
<div class="row"><label>Monthly Revenue (MRR) <span id="revV">$35,000</span></label><input id="rev" type="range" min="0" max="250000" step="2500" value="35000"></div>
<div class="grid">
<div class="kpi"><small>Net Monthly Burn</small><strong id="net">$50k</strong></div>
<div class="kpi"><small>Cash Runway</small><strong id="run">24 mo</strong></div>
<div class="kpi"><small>Default Status</small><strong id="stat">Alive?</strong></div>
</div><div class="bar"><div class="fill" id="fill" style="width:65%"></div></div></div>
<script>
const cash=document.getElementById('cash'),burn=document.getElementById('burn'),rev=document.getElementById('rev');
function update(){
  const c=+cash.value, b=+burn.value, r=+rev.value, net=b-r;
  document.getElementById('cashV').textContent='$'+c.toLocaleString();
  document.getElementById('burnV').textContent='$'+b.toLocaleString();
  document.getElementById('revV').textContent='$'+r.toLocaleString();
  document.getElementById('net').textContent=(net<=0?'+':'-')+'$'+Math.abs(net).toLocaleString();
  if(net<=0){
    document.getElementById('run').textContent='∞ Profitable';
    document.getElementById('stat').textContent='Default Alive';
    document.getElementById('fill').style.width='100%';
  } else {
    const mo=c/net;
    document.getElementById('run').textContent=mo.toFixed(1)+' mo';
    document.getElementById('stat').textContent=mo>=18?'Healthy':mo>=9?'Caution':'Urgent';
    document.getElementById('fill').style.width=Math.min(100,mo/36*100)+'%';
  }
}
[cash,burn,rev].forEach(el=>el.addEventListener('input',update)); update();
</script></body></html>`;
}

export const InteractiveSimulator: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [tab, setTab] = useState<SimTab>('compound');

  // 1. Compound Interest state
  const [initial, setInitial] = useState(25000);
  const [monthly, setMonthly] = useState(1200);
  const [annualRate, setAnnualRate] = useState(9.0);
  const [years, setYears] = useState(20);
  const [inflation, setInflation] = useState(2.5);

  const compoundSeries = useMemo(() => {
    const pts: { year: number; total: number; contributed: number; realTotal: number }[] = [];
    let bal = initial;
    let contrib = initial;
    const r = annualRate / 100 / 12;
    pts.push({ year: 0, total: bal, contributed: contrib, realTotal: bal });
    for (let y = 1; y <= years; y++) {
      for (let m = 0; m < 12; m++) {
        bal = bal * (1 + r) + monthly;
        contrib += monthly;
      }
      const realTotal = bal / Math.pow(1 + inflation / 100, y);
      pts.push({ year: y, total: bal, contributed: contrib, realTotal });
    }
    return pts;
  }, [initial, monthly, annualRate, years, inflation]);

  const finalPoint = compoundSeries[compoundSeries.length - 1];

  // 2. DCF Valuation Sensitivity state
  const [fcfYear1, setFcfYear1] = useState(120); // $M
  const [fcfGrowth, setFcfGrowth] = useState(14); // %
  const [baseWacc, setBaseWacc] = useState(10.0);
  const [baseTermG, setBaseTermG] = useState(3.0);
  const [shares, setShares] = useState(50); // M shares
  const [netDebt, setNetDebt] = useState(150); // $M
  const [currentPrice, setCurrentPrice] = useState(48);

  const waccSteps = [-1.5, -0.75, 0, 0.75, 1.5].map((d) => Number((baseWacc + d).toFixed(2)));
  const termSteps = [-1.0, -0.5, 0, 0.5, 1.0].map((d) => Number((baseTermG + d).toFixed(2)));

  const computeImpliedPrice = (waccPct: number, gPct: number) => {
    const w = waccPct / 100;
    const g = gPct / 100;
    if (w <= g + 0.005) return 0;
    let pvFcf = 0;
    let fcf = fcfYear1;
    for (let t = 1; t <= 5; t++) {
      pvFcf += fcf / Math.pow(1 + w, t);
      fcf *= 1 + fcfGrowth / 100;
    }
    const tv = (fcf * (1 + g)) / (w - g);
    const pvTv = tv / Math.pow(1 + w, 5);
    const ev = pvFcf + pvTv;
    const eqVal = ev - netDebt;
    return Math.max(0, eqVal / Math.max(1, shares));
  };

  // 3. Habit Tracker state
  const [habits, setHabits] = useState<HabitItem[]>(DEFAULT_HABITS);
  const [newHabitName, setNewHabitName] = useState('');

  const toggleHabitDay = (habitId: string, dayIdx: number) => {
    setHabits((prev) =>
      prev.map((h) =>
        h.id === habitId
          ? { ...h, days: h.days.map((d, i) => (i === dayIdx ? !d : d)) }
          : h
      )
    );
  };

  const addHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHabitName.trim()) return;
    setHabits((prev) => [
      ...prev,
      { id: `h-${Date.now()}`, name: newHabitName.trim(), days: Array(14).fill(false) },
    ]);
    setNewHabitName('');
  };

  // 4. 1-Prompt Widget Generator
  const [widgetPrompt, setWidgetPrompt] = useState('SaaS Cash Burn & Runway Simulator with sliders for Cash, Burn, and MRR');
  const [widgetHtml, setWidgetHtml] = useState(() =>
    buildLocalWidgetHtml('SaaS Cash Burn & Runway Simulator')
  );
  const [generatingWidget, setGeneratingWidget] = useState(false);

  const handleGenerateWidget = async () => {
    if (!widgetPrompt.trim()) return;
    setGeneratingWidget(true);
    try {
      if (isRemoteAIEnabled(aiSettings)) {
        const raw = await callLLM(aiSettings, {
          temperature: 0.4,
          systemPrompt:
            'Generate a single-file self-contained dark-mode HTML+CSS+JS interactive browser widget/calculator with live sliders and instant recalculation. Return ONLY valid raw HTML starting with <!doctype html>. No markdown fences.',
          messages: [{ role: 'user', content: widgetPrompt }],
        });
        const cleaned = raw.replace(/^```html\s*/i, '').replace(/```$/i, '').trim();
        setWidgetHtml(cleaned.startsWith('<') ? cleaned : buildLocalWidgetHtml(widgetPrompt));
      } else {
        setWidgetHtml(buildLocalWidgetHtml(widgetPrompt));
      }
    } catch {
      setWidgetHtml(buildLocalWidgetHtml(widgetPrompt));
    } finally {
      setGeneratingWidget(false);
    }
  };

  // SVG Chart geometry for Compound Interest
  const chartW = 640;
  const chartH = 240;
  const pad = 28;
  const maxVal = Math.max(finalPoint.total, 1);
  const toX = (i: number) => pad + (i / Math.max(1, years)) * (chartW - pad * 2);
  const toY = (v: number) => chartH - pad - (v / maxVal) * (chartH - pad * 2);
  const totalPath = compoundSeries.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.total).toFixed(1)}`).join(' ');
  const contribPath = compoundSeries.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.contributed).toFixed(1)}`).join(' ');
  const realPath = compoundSeries.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.realTotal).toFixed(1)}`).join(' ');
  const areaPath = `${totalPath} L${toX(years).toFixed(1)},${(chartH - pad).toFixed(1)} L${toX(0).toFixed(1)},${(chartH - pad).toFixed(1)} Z`;

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-teal-400" />
            Interactive Calculator / Simulator & Widget Builder
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Explore live slider widgets (Compound Interest, DCF Sensitivity Heatmap, Habit Tracker) or generate a custom HTML/JS widget in 1 prompt.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-xl bg-slate-900 border border-slate-800 p-1 gap-1">
          {[
            { id: 'compound', label: 'Compound Interest', icon: TrendingUp },
            { id: 'valuation', label: 'DCF Sensitivity', icon: Grid3X3 },
            { id: 'habits', label: 'Habit Tracker', icon: CheckSquare },
            { id: 'builder', label: '1-Prompt Widget', icon: Wand2 },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as SimTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  active ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Compound Interest Visualizer */}
      {tab === 'compound' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Growth Parameters</h2>
            {[
              { label: 'Initial Principal', val: `$${initial.toLocaleString()}`, min: 0, max: 250000, step: 1000, v: initial, set: setInitial },
              { label: 'Monthly Contribution', val: `$${monthly.toLocaleString()}/mo`, min: 0, max: 10000, step: 100, v: monthly, set: setMonthly },
              { label: 'Expected Annual Return', val: `${annualRate.toFixed(1)}%`, min: 1, max: 18, step: 0.5, v: annualRate, set: setAnnualRate },
              { label: 'Investment Horizon', val: `${years} years`, min: 3, max: 40, step: 1, v: years, set: setYears },
              { label: 'Inflation Rate', val: `${inflation.toFixed(1)}%`, min: 0, max: 8, step: 0.5, v: inflation, set: setInflation },
            ].map((s) => (
              <div key={s.label} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">{s.label}</span>
                  <span className="font-mono font-semibold text-teal-300">{s.val}</span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.v}
                  onChange={(e) => s.set(Number(e.target.value))}
                  className="w-full accent-teal-400"
                />
              </div>
            ))}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
                <div className="text-xs text-slate-400">Projected Nominal Value</div>
                <div className="text-2xl font-bold font-mono text-teal-300 mt-1">
                  ${Math.round(finalPoint.total).toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
                <div className="text-xs text-slate-400">Total Compounding Gain</div>
                <div className="text-2xl font-bold font-mono text-emerald-300 mt-1">
                  +${Math.round(finalPoint.total - finalPoint.contributed).toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4">
                <div className="text-xs text-slate-400">Inflation-Adjusted (Real)</div>
                <div className="text-2xl font-bold font-mono text-indigo-300 mt-1">
                  ${Math.round(finalPoint.realTotal).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">Portfolio Growth Trajectory (Year 0 to {years})</span>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="flex items-center gap-1.5 text-teal-300"><span className="w-2.5 h-2.5 rounded-full bg-teal-400" /> Nominal</span>
                  <span className="flex items-center gap-1.5 text-indigo-300"><span className="w-2.5 h-2.5 rounded-full bg-indigo-400" /> Real</span>
                  <span className="flex items-center gap-1.5 text-slate-400"><span className="w-2.5 h-2.5 rounded-full bg-slate-500" /> Contributed</span>
                </div>
              </div>
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-60 overflow-visible">
                <defs>
                  <linearGradient id="tealGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <path d={areaPath} fill="url(#tealGrad)" />
                <path d={contribPath} fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="5,4" />
                <path d={realPath} fill="none" stroke="#818cf8" strokeWidth="2.2" />
                <path d={totalPath} fill="none" stroke="#2dd4bf" strokeWidth="3" />
              </svg>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DCF Valuation Sensitivity Table */}
      {tab === 'valuation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-3.5">
            <h2 className="text-sm font-semibold text-white">DCF Inputs</h2>
            {[
              { label: 'Year 1 Free Cash Flow ($M)', val: `$${fcfYear1}M`, min: 10, max: 500, step: 5, v: fcfYear1, set: setFcfYear1 },
              { label: '5-Yr FCF CAGR', val: `${fcfGrowth}%`, min: 0, max: 35, step: 1, v: fcfGrowth, set: setFcfGrowth },
              { label: 'Center WACC', val: `${baseWacc.toFixed(1)}%`, min: 6, max: 16, step: 0.5, v: baseWacc, set: setBaseWacc },
              { label: 'Center Terminal Growth (g)', val: `${baseTermG.toFixed(1)}%`, min: 1, max: 5, step: 0.25, v: baseTermG, set: setBaseTermG },
              { label: 'Net Debt ($M)', val: `$${netDebt}M`, min: -500, max: 1000, step: 25, v: netDebt, set: setNetDebt },
              { label: 'Diluted Shares (M)', val: `${shares}M`, min: 5, max: 200, step: 5, v: shares, set: setShares },
              { label: 'Current Share Price', val: `$${currentPrice}`, min: 5, max: 250, step: 1, v: currentPrice, set: setCurrentPrice },
            ].map((s) => (
              <div key={s.label} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">{s.label}</span>
                  <span className="font-mono font-semibold text-teal-300">{s.val}</span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.v}
                  onChange={(e) => s.set(Number(e.target.value))}
                  className="w-full accent-teal-400"
                />
              </div>
            ))}
          </div>

          <div className="lg:col-span-8 rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">Implied Share Price Sensitivity (WACC vs. Terminal Growth)</h2>
                <p className="text-xs text-slate-400">
                  Color-coded vs. current market price (${currentPrice.toFixed(2)}): green = upside, rose = downside.
                </p>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono">
                Base Case: <strong className="text-teal-300">${computeImpliedPrice(baseWacc, baseTermG).toFixed(2)}</strong>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-center border-collapse text-xs font-mono">
                <thead>
                  <tr>
                    <th className="p-3 bg-slate-900/80 border border-slate-800 text-slate-400">WACC \ Term g</th>
                    {termSteps.map((g) => (
                      <th key={g} className="p-3 bg-slate-900/80 border border-slate-800 text-teal-300">
                        {g.toFixed(2)}%
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {waccSteps.map((w, wi) => (
                    <tr key={w}>
                      <td className="p-3 bg-slate-900/80 border border-slate-800 font-semibold text-indigo-300">
                        {w.toFixed(2)}%
                      </td>
                      {termSteps.map((g, gi) => {
                        const price = computeImpliedPrice(w, g);
                        const upside = ((price - currentPrice) / Math.max(1, currentPrice)) * 100;
                        const isCenter = wi === 2 && gi === 2;
                        const bg =
                          upside > 20
                            ? 'bg-emerald-500/25 text-emerald-200'
                            : upside > 0
                            ? 'bg-emerald-500/10 text-emerald-300'
                            : upside > -15
                            ? 'bg-amber-500/10 text-amber-200'
                            : 'bg-rose-500/20 text-rose-200';
                        return (
                          <td
                            key={`${w}-${g}`}
                            className={`p-3 border border-slate-800 ${bg} ${isCenter ? 'ring-2 ring-white/80 font-bold' : ''}`}
                          >
                            <div>${price.toFixed(2)}</div>
                            <div className="text-[10px] opacity-80">
                              {upside >= 0 ? '+' : ''}
                              {upside.toFixed(0)}%
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Habit Tracker */}
      {tab === 'habits' && (
        <div className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">14-Day Compounding Habit Tracker</h2>
              <p className="text-xs text-slate-400">Click any square to toggle completion and build your streak.</p>
            </div>
            <form onSubmit={addHabit} className="flex gap-2">
              <input
                type="text"
                value={newHabitName}
                onChange={(e) => setNewHabitName(e.target.value)}
                placeholder="Add new daily habit..."
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-teal-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>
          </div>

          <div className="space-y-3">
            {habits.map((h) => {
              const completed = h.days.filter(Boolean).length;
              let streak = 0;
              for (let i = h.days.length - 1; i >= 0; i--) {
                if (h.days[i]) streak++;
                else break;
              }
              return (
                <div
                  key={h.id}
                  className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="min-w-[220px]">
                    <div className="text-sm font-medium text-white">{h.name}</div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-slate-400">
                      <span className="flex items-center gap-1 text-amber-300 font-mono">
                        <Flame className="w-3.5 h-3.5" /> {streak}d streak
                      </span>
                      <span className="font-mono">{Math.round((completed / h.days.length) * 100)}% consistency</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {h.days.map((done, di) => (
                      <button
                        key={di}
                        onClick={() => toggleHabitDay(h.id, di)}
                        title={`Day ${di + 1}`}
                        className={`w-7 h-7 rounded-lg text-[10px] font-mono font-semibold transition-all border ${
                          done
                            ? 'bg-teal-500/25 border-teal-400/60 text-teal-200'
                            : 'bg-slate-900 border-slate-800 text-slate-500 hover:border-slate-600'
                        }`}
                      >
                        {di + 1}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: 1-Prompt Widget Generator */}
      {tab === 'builder' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={widgetPrompt}
              onChange={(e) => setWidgetPrompt(e.target.value)}
              placeholder="Describe any calculator or simulator (e.g. Mortgage Payment Simulator, SaaS Runway Calculator)..."
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-teal-500"
            />
            <div className="flex gap-2">
              <button
                onClick={handleGenerateWidget}
                disabled={generatingWidget}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                {generatingWidget ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                Generate Live Widget
              </button>
              <button
                onClick={() => downloadBlob(widgetHtml, 'vibekit_widget.html', 'text/html')}
                className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" /> Export .html
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111622] border border-slate-800 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/60 flex items-center justify-between text-xs">
              <span className="font-semibold text-teal-300">Sandboxed Live Widget Preview</span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    const p = 'Mortgage Payment & Total Interest Calculator';
                    setWidgetPrompt(p);
                    setWidgetHtml(buildLocalWidgetHtml(p));
                  }}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Try Mortgage Preset
                </button>
                <span className="text-slate-600">•</span>
                <button
                  onClick={() => {
                    const p = 'SaaS Cash Burn & Runway Simulator';
                    setWidgetPrompt(p);
                    setWidgetHtml(buildLocalWidgetHtml(p));
                  }}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Try SaaS Burn Preset
                </button>
              </div>
            </div>
            <iframe
              title="Generated Interactive Widget"
              sandbox="allow-scripts"
              srcDoc={widgetHtml}
              className="w-full h-[420px] bg-[#0b0e14]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
