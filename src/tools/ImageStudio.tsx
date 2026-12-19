import React, { useState, useRef, useEffect } from 'react';
import {
  Image as ImageIcon,
  Upload,
  Sparkles,
  Download,
  Pipette,
  Tag,
  Terminal,
  Trash2,
  Loader2,
  Wand2,
  FileJson,
} from 'lucide-react';
import { AISettings } from '../types';
import { callLLM, extractJSON, isRemoteAIEnabled } from '../lib/ai';
import { downloadBlob, downloadJSON } from '../lib/export';

interface ImageItem {
  id: string;
  name: string;
  originalUrl: string;
  cleanedUrl: string;
  width: number;
  height: number;
  sizeKb: number;
  palette: string[];
  tags: string[];
  bgColor: [number, number, number];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function analyzeAndRemoveBg(
  img: HTMLImageElement,
  tolerance: number,
  feather: number,
  overrideBg?: [number, number, number]
): { cleanedUrl: string; palette: string[]; tags: string[]; bgColor: [number, number, number] } {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  const w = canvas.width;
  const h = canvas.height;

  // Sample corners for background color unless user picked one
  const samplePx = (x: number, y: number): [number, number, number] => {
    const idx = (y * w + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2]];
  };

  let bgColor: [number, number, number];
  if (overrideBg) {
    bgColor = overrideBg;
  } else {
    const corners = [
      samplePx(2, 2),
      samplePx(Math.max(0, w - 3), 2),
      samplePx(2, Math.max(0, h - 3)),
      samplePx(Math.max(0, w - 3), Math.max(0, h - 3)),
    ];
    bgColor = [
      Math.round(corners.reduce((s, c) => s + c[0], 0) / 4),
      Math.round(corners.reduce((s, c) => s + c[1], 0) / 4),
      Math.round(corners.reduce((s, c) => s + c[2], 0) / 4),
    ];
  }

  // Dominant palette + brightness metrics (before alpha knockout)
  const buckets = new Map<string, number>();
  let totalLum = 0;
  let sampleCount = 0;
  const step = Math.max(1, Math.floor((w * h) / 6000));

  for (let p = 0; p < w * h; p += step) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    totalLum += 0.299 * r + 0.587 * g + 0.114 * b;
    sampleCount++;
    const qr = Math.round(r / 32) * 32;
    const qg = Math.round(g / 32) * 32;
    const qb = Math.round(b / 32) * 32;
    const hex = rgbToHex(qr, qg, qb);
    buckets.set(hex, (buckets.get(hex) || 0) + 1);
  }

  const palette = Array.from(buckets.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([hex]) => hex);

  // Edge-connected BFS flood fill from all 4 edges so interior matching pixels stay intact!
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const colorDist = (pxIndex: number) => {
    const i = pxIndex * 4;
    const dr = data[i] - bgColor[0];
    const dg = data[i + 1] - bgColor[1];
    const db = data[i + 2] - bgColor[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const enqueueBorder = (x: number, y: number) => {
    const idx = y * w + x;
    if (!visited[idx] && colorDist(idx) <= tolerance + feather) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueueBorder(x, 0);
    enqueueBorder(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueueBorder(0, y);
    enqueueBorder(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const dist = colorDist(idx);
    const i = idx * 4;

    if (dist <= tolerance) {
      data[i + 3] = 0;
    } else if (feather > 0 && dist < tolerance + feather) {
      const alphaScale = (dist - tolerance) / feather;
      data[i + 3] = Math.round(data[i + 3] * alphaScale);
    }

    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0) {
      const n = idx - 1;
      if (!visited[n] && colorDist(n) <= tolerance + feather) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x < w - 1) {
      const n = idx + 1;
      if (!visited[n] && colorDist(n) <= tolerance + feather) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = idx - w;
      if (!visited[n] && colorDist(n) <= tolerance + feather) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y < h - 1) {
      const n = idx + w;
      if (!visited[n] && colorDist(n) <= tolerance + feather) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Automatic smart local tags
  const avgLum = totalLum / Math.max(1, sampleCount);
  const ratio = w / Math.max(1, h);
  const tags: string[] = [];
  tags.push(ratio > 1.2 ? 'landscape' : ratio < 0.85 ? 'portrait' : 'square');
  tags.push(avgLum > 160 ? 'bright-key' : avgLum < 85 ? 'dark-mood' : 'balanced-tone');
  tags.push(Math.max(w, h) >= 1200 ? 'high-res' : 'web-asset');
  tags.push('transparent-png');

  return {
    cleanedUrl: canvas.toDataURL('image/png'),
    palette,
    tags,
    bgColor,
  };
}

function createDemoAssetDataUrl(kind: 'product' | 'badge' | 'chart'): string {
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 360;
  const ctx = c.getContext('2d')!;

  if (kind === 'product') {
    ctx.fillStyle = '#e8eef7';
    ctx.fillRect(0, 0, 480, 360);
    // Stylish headphones / smart speaker silhouette
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(160, 75, 160, 210, 34);
    ctx.fill();
    ctx.fillStyle = '#6366f1';
    ctx.beginPath();
    ctx.arc(240, 145, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(240, 145, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.fillRect(195, 220, 90, 14);
    ctx.fillRect(210, 244, 60, 10);
  } else if (kind === 'badge') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 480, 360);
    ctx.fillStyle = '#ec4899';
    ctx.beginPath();
    ctx.arc(240, 180, 110, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VK', 240, 184);
  } else {
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(0, 0, 480, 360);
    const bars = [90, 145, 120, 200, 175];
    bars.forEach((bh, i) => {
      ctx.fillStyle = i === 3 ? '#10b981' : '#3b82f6';
      ctx.beginPath();
      ctx.roundRect(95 + i * 62, 290 - bh, 42, bh, 8);
      ctx.fill();
    });
  }
  return c.toDataURL('image/png');
}

export const ImageStudio: React.FC<{ aiSettings: AISettings }> = ({ aiSettings }) => {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tolerance, setTolerance] = useState(42);
  const [feather, setFeather] = useState(18);
  const [splitPct, setSplitPct] = useState(50);
  const [backdrop, setBackdrop] = useState<'checker' | 'dark' | 'light' | 'gradient'>('checker');
  const [tagFilter, setTagFilter] = useState('');
  const [aiTagging, setAiTagging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const selected = items.find((i) => i.id === selectedId) || items[0] || null;

  const loadImageUrl = (url: string, name: string, sizeKb: number, tol = tolerance, feath = feather, overrideBg?: [number, number, number]) => {
    return new Promise<ImageItem>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const res = analyzeAndRemoveBg(img, tol, feath, overrideBg);
        const extraTags: string[] = [];
        if (/product|speaker/i.test(name)) extraTags.push('product');
        if (/badge|logo/i.test(name)) extraTags.push('brand-logo');
        if (/chart|graph/i.test(name)) extraTags.push('data-visual');
        resolve({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          originalUrl: url,
          cleanedUrl: res.cleanedUrl,
          width: img.naturalWidth,
          height: img.naturalHeight,
          sizeKb,
          palette: res.palette,
          tags: Array.from(new Set([...res.tags, ...extraTags])),
          bgColor: res.bgColor,
        });
      };
      img.src = url;
    });
  };

  // Load 3 crisp demo images on first mount
  useEffect(() => {
    let mounted = true;
    const initDemos = async () => {
      const demos = await Promise.all([
        loadImageUrl(createDemoAssetDataUrl('product'), 'smart_speaker_product.png', 24),
        loadImageUrl(createDemoAssetDataUrl('badge'), 'vibekit_brand_logo.png', 18),
        loadImageUrl(createDemoAssetDataUrl('chart'), 'quarterly_growth_chart.png', 16),
      ]);
      if (mounted) {
        setItems(demos);
        setSelectedId(demos[0].id);
      }
    };
    initDemos();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reprocessSelected = (nextTol: number, nextFeather: number, overrideBg?: [number, number, number]) => {
    if (!selected) return;
    const img = new Image();
    img.onload = () => {
      const res = analyzeAndRemoveBg(img, nextTol, nextFeather, overrideBg ?? selected.bgColor);
      setItems((prev) =>
        prev.map((it) =>
          it.id === selected.id
            ? { ...it, cleanedUrl: res.cleanedUrl, bgColor: res.bgColor, palette: res.palette }
            : it
        )
      );
    };
    img.src = selected.originalUrl;
  };

  const handleFilesUpload = async (fileList: FileList) => {
    const created: ImageItem[] = [];
    for (const file of Array.from(fileList)) {
      const url = URL.createObjectURL(file);
      const item = await loadImageUrl(url, file.name, Math.round(file.size / 1024));
      created.push(item);
    }
    setItems((prev) => [...created, ...prev]);
    if (created[0]) setSelectedId(created[0].id);
  };

  const handlePickColorOnImage = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!selected) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;

    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const x = Math.max(0, Math.min(c.width - 1, Math.floor(rx * c.width)));
      const y = Math.max(0, Math.min(c.height - 1, Math.floor(ry * c.height)));
      const px = ctx.getImageData(x, y, 1, 1).data;
      reprocessSelected(tolerance, feather, [px[0], px[1], px[2]]);
    };
    img.src = selected.originalUrl;
  };

  const handleVisionTag = async () => {
    if (!selected || !isRemoteAIEnabled(aiSettings)) return;
    setAiTagging(true);
    try {
      const base64 = selected.originalUrl.startsWith('data:')
        ? selected.originalUrl.split(',')[1]
        : await fetch(selected.originalUrl)
            .then((r) => r.blob())
            .then(
              (blob) =>
                new Promise<string>((resolve) => {
                  const fr = new FileReader();
                  fr.onload = () => resolve(String(fr.result).split(',')[1]);
                  fr.readAsDataURL(blob);
                })
            );
      const raw = await callLLM(aiSettings, {
        jsonMode: true,
        imageBase64: base64,
        imageMime: 'image/png',
        systemPrompt: 'Return strict JSON {"tags": string[]} with 5-8 concise lowercase semantic tags describing the image.',
        messages: [{ role: 'user', content: 'Tag this image for asset organization.' }],
      });
      const parsed = extractJSON<{ tags: string[] }>(raw);
      if (Array.isArray(parsed.tags)) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === selected.id ? { ...it, tags: Array.from(new Set([...parsed.tags, ...it.tags])) } : it
          )
        );
      }
    } finally {
      setAiTagging(false);
    }
  };

  const downloadCleanPng = (item: ImageItem) => {
    const a = document.createElement('a');
    a.href = item.cleanedUrl;
    a.download = `${item.name.replace(/\.[^.]+$/, '')}_nobg.png`;
    a.click();
  };

  const filteredItems = items.filter((it) => {
    if (!tagFilter.trim()) return true;
    const q = tagFilter.toLowerCase();
    return it.name.toLowerCase().includes(q) || it.tags.some((t) => t.toLowerCase().includes(q));
  });

  const backdropClass =
    backdrop === 'checker'
      ? 'bg-checkerboard'
      : backdrop === 'dark'
      ? 'bg-slate-950'
      : backdrop === 'light'
      ? 'bg-white'
      : 'bg-gradient-to-br from-indigo-600 via-purple-600 to-rose-500';

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2.5">
            <ImageIcon className="w-5 h-5 text-rose-400" />
            Smart Background Remover & Image Tagger
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Batch-clean transparent PNGs locally with edge-connected matting & eyedropper keying, auto-extract color palettes & tags, or run the included Python <code className="text-rose-300">rembg</code> CLI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleFilesUpload(e.target.files);
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" /> Batch Upload Images
          </button>
          <button
            onClick={() =>
              downloadJSON(
                items.map(({ name, width, height, palette, tags }) => ({ name, width, height, palette, tags })),
                'image_tag_manifest.json'
              )
            }
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <FileJson className="w-3.5 h-3.5" /> Export Manifest
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Batch Queue + Tag Filter */}
        <div className="lg:col-span-4 space-y-3">
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-3">
            <input
              type="text"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              placeholder="Filter batch by filename or tag..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
              {filteredItems.map((it) => {
                const active = selected?.id === it.id;
                return (
                  <div
                    key={it.id}
                    onClick={() => setSelectedId(it.id)}
                    className={`cursor-pointer p-2.5 rounded-xl border flex items-center gap-3 transition-colors ${
                      active
                        ? 'bg-rose-500/10 border-rose-500/40'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <img
                      src={it.cleanedUrl}
                      alt={it.name}
                      className="w-12 h-12 rounded-lg object-contain bg-checkerboard shrink-0 border border-slate-700"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{it.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {it.width}×{it.height} • {it.sizeKb} KB
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {it.tags.slice(0, 3).map((t) => (
                          <span key={t} className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300">
                            #{t}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setItems((prev) => prev.filter((x) => x.id !== it.id));
                      }}
                      className="p-1 text-slate-500 hover:text-rose-400"
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Local Python CLI callout */}
          <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-rose-400" /> Local Python Batch CLI Included
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Need neural U2-Net matting for 500+ photos offline? Run the bundled script:
            </p>
            <code className="block p-2 rounded-lg bg-slate-950 border border-slate-800 text-[10px] text-rose-200 overflow-x-auto">
              python scripts/batch_image_clean.py --input ./raw --output ./clean
            </code>
          </div>
        </div>

        {/* Right: Interactive Matting Stage & Metadata */}
        <div className="lg:col-span-8 space-y-4">
          {selected && (
            <>
              <div className="rounded-2xl bg-[#111622] border border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Pipette className="w-3.5 h-3.5 text-rose-400" />
                    <span>Click anywhere on the image to sample a custom background color</span>
                    <span
                      className="w-4 h-4 rounded border border-white/30 inline-block"
                      style={{ backgroundColor: rgbToHex(...selected.bgColor) }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['checker', 'dark', 'light', 'gradient'] as const).map((b) => (
                      <button
                        key={b}
                        onClick={() => setBackdrop(b)}
                        className={`px-2 py-1 rounded-md text-[11px] capitalize border ${
                          backdrop === b
                            ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Before / After Split Stage */}
                <div className={`relative rounded-xl overflow-hidden border border-slate-700/80 h-80 flex items-center justify-center ${backdropClass}`}>
                  <img
                    src={selected.cleanedUrl}
                    alt="Background removed"
                    onClick={handlePickColorOnImage}
                    className="max-h-full max-w-full object-contain cursor-crosshair select-none"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden pointer-events-none flex items-center justify-center bg-slate-900/20"
                    style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                  >
                    <img
                      src={selected.originalUrl}
                      alt="Original"
                      className="max-h-full max-w-full object-contain select-none"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white shadow pointer-events-none"
                    style={{ left: `${splitPct}%` }}
                  />
                  <span className="absolute top-2.5 left-3 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono text-white">
                    ORIGINAL
                  </span>
                  <span className="absolute top-2.5 right-3 px-2 py-0.5 rounded bg-rose-600/90 text-[10px] font-mono text-white">
                    CLEANED PNG
                  </span>
                </div>

                {/* Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Before / After Split</span>
                      <span className="font-mono text-slate-200">{splitPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={splitPct}
                      onChange={(e) => setSplitPct(Number(e.target.value))}
                      className="w-full accent-rose-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Color Tolerance</span>
                      <span className="font-mono text-rose-300">{tolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={130}
                      value={tolerance}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setTolerance(v);
                        reprocessSelected(v, feather);
                      }}
                      className="w-full accent-rose-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Edge Feathering</span>
                      <span className="font-mono text-rose-300">{feather}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={feather}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setFeather(v);
                        reprocessSelected(tolerance, v);
                      }}
                      className="w-full accent-rose-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <button
                    onClick={() => downloadCleanPng(selected)}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Transparent PNG
                  </button>
                  <button
                    onClick={handleVisionTag}
                    disabled={aiTagging || !isRemoteAIEnabled(aiSettings)}
                    title={isRemoteAIEnabled(aiSettings) ? 'Run Vision LLM tagging' : 'Configure Gemini/OpenAI/Anthropic in Settings for Vision AI tags'}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    {aiTagging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5 text-rose-400" />}
                    {isRemoteAIEnabled(aiSettings) ? 'Deep Vision AI Tag' : 'Vision AI Tag (Add API Key)'}
                  </button>
                </div>
              </div>

              {/* Palette & Tags */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-rose-400" /> Dominant Palette
                  </div>
                  <div className="flex items-center gap-2">
                    {selected.palette.map((hex) => (
                      <div key={hex} className="flex flex-col items-center gap-1">
                        <div className="w-9 h-9 rounded-lg border border-slate-700" style={{ backgroundColor: hex }} />
                        <span className="text-[10px] font-mono text-slate-400">{hex}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#111622] border border-slate-800 p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-rose-400" /> Auto-Generated Tags
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.tags.map((t) => (
                      <span
                        key={t}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs font-medium text-rose-200"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
