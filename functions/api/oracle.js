// ═══════════════════════════════════════════════════════════════════════════
// Shintaku Oracle — Cloudflare Pages Function
// Protects the Anthropic API key and validates user input.
// (Ported from the original Vercel serverless function: api/oracle.js)
// ═══════════════════════════════════════════════════════════════════════════

const MAX_NAME = 30;
const MAX_FIELD = 160;

// Simple in-memory rate limit (resets when the Worker isolate recycles).
// For production-grade rate limiting across isolates, use Cloudflare KV or Durable Objects.
const rateStore = new Map();
const RATE_WINDOW_MS = 60_000; // 1 minute window
const RATE_MAX = 5; // max 5 oracle calls per IP per minute

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function checkRate(ip) {
  const now = Date.now();
  const entry = rateStore.get(ip) || { count: 0, start: now };
  if (now - entry.start > RATE_WINDOW_MS) {
    entry.count = 0;
    entry.start = now;
  }
  entry.count += 1;
  rateStore.set(ip, entry);

  // Housekeeping: drop stale entries occasionally
  if (rateStore.size > 1000) {
    for (const [k, v] of rateStore) {
      if (now - v.start > RATE_WINDOW_MS * 5) rateStore.delete(k);
    }
  }
  return entry.count <= RATE_MAX;
}

function sanitize(str, maxLen) {
  if (typeof str !== 'string') return '';
  // Collapse whitespace, strip control chars, trim, truncate
  return str
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildPrompt(name, emotion, wish) {
  return `あなたは古代日本の神道・古事記・日本書紀・日月神示に深く精通した神託師である。
以下の魂のしるしから、この人だけの「個人創世神話」を織り出しなさい。

名: ${name}
いま胸にあるもの: ${emotion}
一つの願い: ${wish}

必ず下記のJSON形式のみで、他の文章・コードブロック・説明を一切含めずに返答せよ。
全文日本語で、詩的・神秘的・古語調を混ぜて書くこと。

{
"cosmicName": "2〜4字の漢字による宇宙名（この人の魂の本名）",
"cosmicNameReading": "ひらがな読み",
"cosmicNameMeaning": "英語訳 (short, poetic, lowercase)",
"element": "主要属性：炎・水・風・土・光・闇・星・音・夢 のいずれか一つ",
"divineArchetype": "神格名（古事記・日本書紀の神、または独自の神格、漢字で）",
"archetypeDescription": "その神格がこの人の中でどう現れるかの説明、60字以内",
"originMyth": "この人の創世神話。『はじめに〜』で始まる詩的な散文、140〜180字、古語調",
"mission": "宇宙的使命、『〜こと』で終わる、40字以内",
"sacredTruth": "この人が気づくべき真理、30字以内の短い警句",
"mandalaParams": {
"layers": 5から9の整数,
"symmetry": 6から12の偶数,
"primaryHue": 0から360の整数,
"secondaryHue": 0から360の整数,
"complexity": 0.3から0.9の小数
}
}`;
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 200, headers: CORS_HEADERS });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  // API key check
  if (!env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set');
    return json({ error: 'Server misconfigured' }, 500);
  }

  // Rate limiting (Cloudflare exposes the client IP via this header)
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!checkRate(ip)) {
    return json({ error: '請求が多すぎます。少し時間を置いて再度お試しください。' }, 429);
  }

  // Parse body
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  body = body || {};

  const name = sanitize(body.name, MAX_NAME);
  const emotion = sanitize(body.emotion, MAX_FIELD);
  const wish = sanitize(body.wish, MAX_FIELD);

  if (!name || !emotion || !wish) {
    return json({ error: '三つのしるし全てをお捧げください' }, 400);
  }

  const MODEL = env.ANTHROPIC_MODEL || 'claude-opus-4-7';

  try {
    const anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1200,
        messages: [{ role: 'user', content: buildPrompt(name, emotion, wish) }],
      }),
    });

    if (!anthropicRes.ok) {
      const errText = await anthropicRes.text();
      console.error('Anthropic API error:', anthropicRes.status, errText);
      return json({ error: '神々、沈黙せり。しばし時を置きて、再び請え。' }, 502);
    }

    const data = await anthropicRes.json();
    const text = (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');

    // Extract JSON from response
    const clean = text.replace(/```json|```/g, '').trim();
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) {
      console.error('No JSON in response:', text);
      return json({ error: '神託が定まらず。再度お試しください。' }, 502);
    }

    let oracle;
    try {
      oracle = JSON.parse(match[0]);
    } catch (parseErr) {
      console.error('JSON parse failed:', parseErr, match[0]);
      return json({ error: '神託が定まらず。再度お試しください。' }, 502);
    }

    // Basic shape validation
    const requiredFields = [
      'cosmicName', 'cosmicNameReading', 'cosmicNameMeaning', 'element',
      'divineArchetype', 'archetypeDescription', 'originMyth',
      'mission', 'sacredTruth', 'mandalaParams',
    ];
    for (const f of requiredFields) {
      if (!(f in oracle)) {
        console.error('Missing field in oracle:', f);
        return json({ error: '神託が不完全でした。再度お試しください。' }, 502);
      }
    }

    return json({ oracle }, 200);
  } catch (err) {
    console.error('Handler error:', err);
    return json({ error: 'Internal server error' }, 500);
  }
}
