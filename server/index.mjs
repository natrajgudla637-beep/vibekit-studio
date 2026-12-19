import express from 'express';
import cors from 'cors';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '25mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'vibekit-studio-api', timestamp: new Date().toISOString() });
});

// Safe Article URL fetcher & HTML-to-text extractor (for Tool #4)
app.post('/api/fetch-url', async (req, res) => {
  const { url } = req.body || {};
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Missing url parameter' });
  }
  let parsed;
  try {
    parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).json({ error: 'Only http/https URLs are supported' });
    }
  } catch {
    return res.status(400).json({ error: 'Invalid URL format' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const resp = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      return res.status(502).json({ error: `Remote server returned HTTP ${resp.status}` });
    }
    const html = await resp.text();

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : parsed.hostname;

    const metaDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i)
      || html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i);
    const description = metaDescMatch ? decodeEntities(metaDescMatch[1].trim()) : '';

    // Focus on <article> or <main> if available
    const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)
      || html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    const rawBody = articleMatch ? articleMatch[1] : html;

    const cleaned = rawBody
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
      .replace(/<\/(p|div|h1|h2|h3|h4|li|br|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .split('\n')
      .map((line) => decodeEntities(line.replace(/\s+/g, ' ').trim()))
      .filter((line) => line.length > 25)
      .join('\n\n')
      .slice(0, 14000);

    res.json({ title, description, content: cleaned, url: parsed.toString() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch URL' });
  }
});

// Unified CORS-free LLM proxy for Gemini, OpenAI, Anthropic, and local Ollama
app.post('/api/llm', async (req, res) => {
  const { provider, apiKey, model, baseUrl, messages, systemPrompt, temperature = 0.3, jsonMode = false, imageBase64, imageMime } = req.body || {};

  try {
    if (provider === 'openai') {
      if (!apiKey) return res.status(400).json({ error: 'OpenAI API key is required' });
      const formattedMessages = [];
      if (systemPrompt) formattedMessages.push({ role: 'system', content: systemPrompt });
      for (const m of messages || []) {
        if (m.imageBase64) {
          formattedMessages.push({
            role: m.role,
            content: [
              { type: 'text', text: m.content },
              { type: 'image_url', image_url: { url: `data:${m.imageMime || 'image/png'};base64,${m.imageBase64}` } },
            ],
          });
        } else {
          formattedMessages.push({ role: m.role, content: m.content });
        }
      }
      if (imageBase64 && formattedMessages.length > 0) {
        const last = formattedMessages[formattedMessages.length - 1];
        if (typeof last.content === 'string') {
          last.content = [
            { type: 'text', text: last.content },
            { type: 'image_url', image_url: { url: `data:${imageMime || 'image/png'};base64,${imageBase64}` } },
          ];
        }
      }

      const body = {
        model: model || 'gpt-4o-mini',
        messages: formattedMessages,
        temperature,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      };
      const resp = await fetch(`${baseUrl || 'https://api.openai.com/v1'}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok) return res.status(resp.status).json({ error: data.error?.message || 'OpenAI request failed' });
      return res.json({ text: data.choices?.[0]?.message?.content || '' });
    }

    if (provider === 'gemini') {
      if (!apiKey) return res.status(400).json({ error: 'Gemini API key is required' });
      const mdl = model || 'gemini-2.5-flash';
      const contents = (messages || []).map((m) => {
        const parts = [{ text: m.content }];
        if (m.imageBase64) {
          parts.push({ inline_data: { mime_type: m.imageMime || 'image/png', data: m.imageBase64 } });
        }
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
      });
      if (imageBase64 && contents.length > 0) {
        contents[contents.length - 1].parts.push({
          inline_data: { mime_type: imageMime || 'image/png', data: imageBase64 },
        });
      }

      const body = {
        contents,
        ...(systemPrompt ? { system_instruction: { parts: [{ text: systemPrompt }] } } : {}),
        generationConfig: {
          temperature,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      };
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      );
      const data = await resp.json();
      if (!resp.ok) return res.status(resp.status).json({ error: data.error?.message || 'Gemini request failed' });
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      return res.json({ text });
    }

    if (provider === 'anthropic') {
      if (!apiKey) return res.status(400).json({ error: 'Anthropic API key is required' });
      const formatted = (messages || []).map((m) => {
        if (m.imageBase64) {
          return {
            role: m.role,
            content: [
              { type: 'image', source: { type: 'base64', media_type: m.imageMime || 'image/png', data: m.imageBase64 } },
              { type: 'text', text: m.content },
            ],
          };
        }
        return { role: m.role, content: m.content };
      });
      if (imageBase64 && formatted.length > 0 && typeof formatted[formatted.length - 1].content === 'string') {
        const lastText = formatted[formatted.length - 1].content;
        formatted[formatted.length - 1].content = [
          { type: 'image', source: { type: 'base64', media_type: imageMime || 'image/png', data: imageBase64 } },
          { type: 'text', text: lastText },
        ];
      }

      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: model || 'claude-3-5-sonnet-latest',
          max_tokens: 4096,
          temperature,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: formatted,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) return res.status(resp.status).json({ error: data.error?.message || 'Anthropic request failed' });
      const text = (data.content || []).map((b) => b.text || '').join('');
      return res.json({ text });
    }

    if (provider === 'ollama') {
      const host = (baseUrl || 'http://localhost:11434').replace(/\/$/, '');
      const formatted = [];
      if (systemPrompt) formatted.push({ role: 'system', content: systemPrompt });
      for (const m of messages || []) {
        formatted.push({
          role: m.role,
          content: m.content,
          ...(m.imageBase64 ? { images: [m.imageBase64] } : {}),
        });
      }
      const resp = await fetch(`${host}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model || 'llama3.2',
          messages: formatted,
          stream: false,
          ...(jsonMode ? { format: 'json' } : {}),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) return res.status(resp.status).json({ error: data.error || 'Ollama request failed' });
      return res.json({ text: data.message?.content || '' });
    }

    return res.status(400).json({ error: `Unsupported provider: ${provider}` });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'LLM proxy error' });
  }
});

// Check local Ollama models
app.get('/api/ollama/models', async (req, res) => {
  const host = (typeof req.query.baseUrl === 'string' && req.query.baseUrl) || 'http://localhost:11434';
  try {
    const resp = await fetch(`${host.replace(/\/$/, '')}/api/tags`);
    if (!resp.ok) return res.json({ available: false, models: [] });
    const data = await resp.json();
    res.json({ available: true, models: (data.models || []).map((m) => m.name) });
  } catch {
    res.json({ available: false, models: [] });
  }
});

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

app.listen(PORT, () => {
  console.log(`VibeKit Studio API listening on http://localhost:${PORT}`);
});
