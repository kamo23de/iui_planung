// Feedback-Dienst für die Anwendung „Personalplanung Fakultät IuI“ (Cloudflare Worker).
//
// Nimmt Rückmeldungen aus der Anwendung entgegen und legt daraus ein Issue in einem (privaten) GitHub-
// Repository an. Der GitHub-Schlüssel bleibt hier im Dienst und erscheint nie in der Anwendung.
// Nutzerinnen und Nutzer brauchen kein GitHub-Konto.
//
// Einstellungen (Cloudflare → Worker → Settings → Variables and Secrets):
//   GITHUB_TOKEN     (Secret)  Fine-grained Token, nur für das Feedback-Repository, Recht „Issues: Read and write“
//   GITHUB_REPO      (Text)    z. B. kamo23de/iui_planung_feedback
//   ALLOWED_ORIGINS  (Text)    erlaubte Herkunft, kommagetrennt, z. B. https://kamo23de.github.io,null
//                              („null“ = lokal geöffnete HTML-Datei). Leer = jede Herkunft.
// Anleitung: feedback-worker/ANLEITUNG.md

export const CATEGORIES = {
  fehler: {label: 'Fehler', labels: ['bug', 'feedback']},
  verbesserung: {label: 'Verbesserung', labels: ['enhancement', 'feedback']},
  allgemein: {label: 'Allgemein', labels: ['feedback']},
};
export const LIMITS = {bodyBytes: 16000, text: [10, 4000], title: 100, name: 100, perWindow: 5, windowMs: 10 * 60 * 1000};

// Einfache Mengenbremse je IP-Adresse (je Worker-Instanz; genügt gegen versehentliches Mehrfachsenden und einfachen Missbrauch)
const hits = new Map();
export function rateLimited(ip, now = Date.now()) {
  const list = (hits.get(ip) || []).filter(t => now - t < LIMITS.windowMs);
  if (list.length >= LIMITS.perWindow) { hits.set(ip, list); return true; }
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < LIMITS.windowMs)) hits.delete(k);
  return false;
}
export function resetRateLimit() { hits.clear(); }

const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400'};
const json = (status, data) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', ...CORS}});

/** Prüft die Eingaben. Rückgabe: Liste der Fehlermeldungen (leer = in Ordnung). */
export function validate(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['Ungültige Anfrage.'];
  if (!Object.hasOwn(CATEGORIES, p.category)) e.push('Unbekannte Kategorie.');
  const text = typeof p.text === 'string' ? p.text.trim() : '';
  if (text.length < LIMITS.text[0]) e.push(`Die Beschreibung ist zu kurz (mindestens ${LIMITS.text[0]} Zeichen).`);
  if (text.length > LIMITS.text[1]) e.push(`Die Beschreibung ist zu lang (höchstens ${LIMITS.text[1]} Zeichen).`);
  if (p.title != null && (typeof p.title !== 'string' || p.title.length > LIMITS.title)) e.push(`Der Betreff ist zu lang (höchstens ${LIMITS.title} Zeichen).`);
  if (p.name != null && (typeof p.name !== 'string' || p.name.length > LIMITS.name)) e.push(`Der Name ist zu lang (höchstens ${LIMITS.name} Zeichen).`);
  if (p.context != null && typeof p.context !== 'object') e.push('Ungültige technische Angaben.');
  return e;
}

// @-Erwähnungen unschädlich machen (keine Benachrichtigungen an fremde GitHub-Konten)
const noMention = s => String(s).replace(/@(?=[A-Za-z0-9-])/g, '@​');
const oneLine = s => noMention(String(s ?? '').replace(/[\r\n]+/g, ' ').trim());

/** Baut Titel, Text und Labels des Issues. */
export function buildIssue(p, now = new Date()) {
  const cat = CATEGORIES[p.category];
  const text = noMention(p.text.trim());
  const subject = oneLine(p.title) || oneLine(p.text).slice(0, 70) + (oneLine(p.text).length > 70 ? ' …' : '');
  const ctx = p.context && typeof p.context === 'object' ? p.context : null;
  const meta = [
    `**Kategorie:** ${cat.label}`,
    `**Von:** ${oneLine(p.name) || '_ohne Namen_'}`,
    ctx && ctx.view ? `**Ansicht:** ${oneLine(ctx.view)}` : '',
    ctx && ctx.data ? `**Daten:** ${oneLine(ctx.data)}` : '',
    ctx && ctx.version ? `**Version:** ${oneLine(ctx.version)}` : '',
    ctx && ctx.screen ? `**Bildschirm:** ${oneLine(ctx.screen)}` : '',
    ctx && ctx.browser ? `**Browser:** \`${oneLine(ctx.browser).replace(/`/g, "'").slice(0, 300)}\`` : '',
    `**Eingegangen:** ${now.toISOString().replace('T', ' ').slice(0, 16)} UTC`,
  ].filter(Boolean).join('  \n');
  return {title: `[${cat.label}] ${subject}`.slice(0, 200), body: `${meta}\n\n---\n\n${text}\n\n---\n_Über den Feedback-Dialog der Anwendung eingegangen._`, labels: cat.labels};
}

async function createIssue(env, issue) {
  const send = labels => fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'iui-planung-feedback', 'Content-Type': 'application/json'},
    body: JSON.stringify(labels ? issue : {title: issue.title, body: issue.body}),
  });
  let res = await send(true);
  if (res.status === 422) res = await send(false);   // z. B. Problem mit Labels: ohne Labels erneut versuchen
  return res;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
    const configured = !!(env.GITHUB_TOKEN && env.GITHUB_REPO);
    if (request.method === 'GET') return json(200, {ok: true, service: 'Feedback Personalplanung IuI', configured});
    if (request.method !== 'POST') return json(405, {ok: false, error: 'Nur POST ist erlaubt.'});
    if (!configured) return json(500, {ok: false, error: 'Der Feedback-Dienst ist noch nicht vollständig eingerichtet.'});

    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const origin = request.headers.get('Origin') || 'null';
    if (allowed.length && !allowed.includes(origin)) return json(403, {ok: false, error: 'Herkunft nicht zugelassen.'});

    const raw = await request.text();
    if (raw.length > LIMITS.bodyBytes) return json(413, {ok: false, error: 'Die Nachricht ist zu groß.'});
    let p;
    try { p = JSON.parse(raw); } catch (e) { return json(400, {ok: false, error: 'Ungültige Anfrage.'}); }
    if (p && p.website) return json(200, {ok: true});   // Lockfeld für Bots ausgefüllt: still verwerfen

    const errors = validate(p);
    if (errors.length) return json(400, {ok: false, error: errors.join(' ')});
    if (rateLimited(request.headers.get('CF-Connecting-IP') || 'unbekannt')) return json(429, {ok: false, error: 'Zu viele Rückmeldungen in kurzer Zeit. Bitte in einigen Minuten erneut versuchen.'});

    try {
      const res = await createIssue(env, buildIssue(p));
      if (!res.ok) return json(502, {ok: false, error: `GitHub hat die Rückmeldung nicht angenommen (Status ${res.status}).`});
      const data = await res.json();
      return json(200, {ok: true, number: data.number});
    } catch (e) {
      return json(502, {ok: false, error: 'GitHub ist gerade nicht erreichbar. Bitte später erneut versuchen.'});
    }
  },
};
