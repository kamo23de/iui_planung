// Feedback: Rückmeldung als GitHub-Issue, ohne GitHub-Konto. Die Anwendung schickt nur das, was im Dialog steht,
// an einen kleinen Weiterleitungsdienst (feedback-worker/), der das Issue im privaten Feedback-Repository anlegt.
// Die Adresse des Dienstes trägt der Build aus feedback.config.json ein; nur zu ihr erlaubt die CSP eine Verbindung.
import {$, $$, esc} from './util.js';
import {S} from './state.js';

export const FEEDBACK_URL = '/*FEEDBACK_URL*/';
export const feedbackUrl = () => FEEDBACK_URL.startsWith('/*') ? '' : FEEDBACK_URL;
export const FB_CATS = {fehler: 'Fehler', verbesserung: 'Verbesserung', allgemein: 'Allgemein'};
export const FB_LIMITS = {text: [10, 4000], title: 100, name: 100};
const FB = {cat: 'fehler', confirmed: false, sending: false};

/** Technische Angaben ohne Personaldaten: aktuelle Ansicht, Art der Daten, Bildschirm, Browser. */
export function fbContext() {
  const tab = document.querySelector('#tabs button.on');
  return {
    view: S.raw ? (tab ? tab.childNodes[0].textContent.trim() : '') : 'Startseite',
    data: S.raw ? (S.isDemo ? 'Demodaten' : 'eigene Tabelle') : 'keine Daten geladen',
    screen: `${innerWidth} × ${innerHeight}`,
    browser: navigator.userAgent,
  };
}
/** Inhalt der Anfrage an den Dienst. website = Lockfeld für Bots (bleibt bei Menschen leer). */
export function fbPayload({category, title = '', text = '', name = '', website = '', withContext = true}, context) {
  const p = {category, title: title.trim(), text: text.trim(), name: name.trim(), website};
  if (withContext && context) p.context = context;
  return p;
}
/** Prüfung vor dem Senden (dieselben Grenzen wie im Dienst). */
export function fbValidate(p) {
  const e = [];
  if (!(p.category in FB_CATS)) e.push('Bitte eine Kategorie wählen.');
  if (p.text.length < FB_LIMITS.text[0]) e.push(`Bitte beschreiben Sie Ihr Anliegen etwas ausführlicher (mindestens ${FB_LIMITS.text[0]} Zeichen).`);
  if (p.text.length > FB_LIMITS.text[1]) e.push(`Die Beschreibung ist zu lang (höchstens ${FB_LIMITS.text[1]} Zeichen).`);
  if (p.title.length > FB_LIMITS.title) e.push(`Der Betreff ist zu lang (höchstens ${FB_LIMITS.title} Zeichen).`);
  if (p.name.length > FB_LIMITS.name) e.push(`Der Name ist zu lang (höchstens ${FB_LIMITS.name} Zeichen).`);
  return e;
}
/** Begriffe im Text, die in der geladenen Tabelle als Nachname, Vorname oder Personalnummer vorkommen.
 *  Nur ein Hinweis vor dem Senden – Treffer können auch gewöhnliche Wörter sein (z. B. „Koch“). */
export function fbPersonalHits(text, recs) {
  if (!recs || !recs.length) return [];
  const names = new Set(), pnrs = new Set();
  for (const r of recs) {
    for (const n of [r.name, r.vorname]) for (const w of String(n || '').split(/[\s,-]+/)) if (w.length >= 3) names.add(w.toLowerCase());
    if (r.pnr && String(r.pnr).length >= 4) pnrs.add(String(r.pnr));
  }
  const hits = new Set();
  for (const t of String(text).split(/[^\p{L}\p{N}]+/u)) {
    if (!t) continue;
    if (/^\d+$/.test(t) ? pnrs.has(t) : (t[0] === t[0].toUpperCase() && names.has(t.toLowerCase()))) hits.add(t);
  }
  return [...hits];
}

const formEl = id => $('#' + id);
function setCat(c) { FB.cat = c; $$('#fbCat button').forEach(b => b.classList.toggle('on', b.dataset.v === c)); }
function fbStatus(html, cls = '') { const el = formEl('fbStatus'); el.className = 'fb-status ' + cls; el.innerHTML = html; }
function counter() { const n = formEl('fbText').value.trim().length; formEl('fbCount').textContent = `${n} / ${FB_LIMITS.text[1]}`; }
function showContext() {
  const c = fbContext();
  formEl('fbCtxList').innerHTML = [['Ansicht', c.view], ['Daten', c.data], ['Bildschirm', c.screen], ['Browser', c.browser]].map(([k, v]) => `<li><b>${k}:</b> ${esc(v)}</li>`).join('');
}

export function openFeedback() {
  FB.confirmed = false; FB.sending = false;
  formEl('fbForm').classList.remove('hidden'); formEl('fbDone').classList.add('hidden');
  formEl('fbWarn').classList.add('hidden'); formEl('fbSend').textContent = 'Senden'; formEl('fbSend').disabled = false;
  const url = feedbackUrl();
  formEl('fbOff').classList.toggle('hidden', !!url);
  formEl('fbSend').disabled = !url;
  fbStatus('');
  setCat(FB.cat); counter(); showContext();
  formEl('fbOverlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => formEl('fbText').focus(), 30);
}
export function closeFeedback() {
  if (FB.sending) return;
  formEl('fbOverlay').classList.add('hidden'); document.body.style.overflow = '';
}
function resetForm() { ['fbSubj', 'fbText', 'fbWebsite'].forEach(id => { formEl(id).value = ''; }); counter(); }

export async function sendFeedback() {
  const url = feedbackUrl(); if (!url || FB.sending) return;
  const p = fbPayload({category: FB.cat, title: formEl('fbSubj').value, text: formEl('fbText').value, name: formEl('fbName').value,
    website: formEl('fbWebsite').value, withContext: formEl('fbCtx').checked}, fbContext());
  const errors = fbValidate(p);
  if (errors.length) { fbStatus(errors.map(esc).join('<br>'), 'sev-E'); return; }
  // Schutz vor versehentlich eingetippten Personaldaten (Namen, Personalnummern aus der geladenen Tabelle)
  const hits = FB.confirmed ? [] : fbPersonalHits(`${p.title} ${p.text}`, S.isDemo ? [] : S.recs);
  if (hits.length) {
    formEl('fbWarn').innerHTML = `⚠ Ihr Text enthält Begriffe, die in der geladenen Tabelle als Name oder Personalnummer vorkommen: <b>${hits.map(esc).join(', ')}</b>.
      Rückmeldungen sollen keine Personaldaten von Beschäftigten enthalten. Bitte prüfen und ggf. umformulieren – oder bewusst trotzdem senden.`;
    formEl('fbWarn').classList.remove('hidden'); formEl('fbSend').textContent = 'Trotzdem senden'; FB.confirmed = true; return;
  }
  FB.sending = true; formEl('fbSend').disabled = true; fbStatus('Wird gesendet …');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    // text/plain: einfache Anfrage ohne Vorabprüfung (CORS-Preflight); der Dienst liest JSON
    const res = await fetch(url, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(p), signal: ctl.signal});
    let data = {}; try { data = await res.json(); } catch (e) { /* keine JSON-Antwort */ }
    if (!res.ok || !data.ok) throw new Error(data.error || `Der Feedback-Dienst antwortet mit Status ${res.status}.`);
    formEl('fbForm').classList.add('hidden'); formEl('fbDone').classList.remove('hidden');
    formEl('fbDoneText').textContent = data.number ? `Ihre Rückmeldung ist als Nr. ${data.number} eingegangen.` : 'Ihre Rückmeldung ist eingegangen.';
    resetForm();
  } catch (e) {
    fbStatus(esc(e.name === 'AbortError' ? 'Der Feedback-Dienst antwortet nicht. Bitte später erneut versuchen.' :
      /Failed to fetch|NetworkError|Load failed/i.test(e.message) ? 'Keine Verbindung zum Feedback-Dienst. Bitte Internetverbindung prüfen und erneut versuchen.' : e.message) +
      ' <button type="button" id="fbCopy">Text kopieren</button>', 'sev-E');
    const cp = formEl('fbCopy'); if (cp) cp.onclick = () => { try { navigator.clipboard.writeText(formEl('fbText').value); cp.textContent = 'Kopiert'; } catch (x) { /* nicht verfügbar */ } };
  } finally {
    clearTimeout(timer); FB.sending = false; formEl('fbSend').disabled = !feedbackUrl();
  }
}
export function initFeedback() {
  formEl('fbBtn').onclick = openFeedback;
  formEl('fbClose').onclick = closeFeedback; formEl('fbCancel').onclick = closeFeedback; formEl('fbDoneClose').onclick = closeFeedback;
  formEl('fbAgain').onclick = openFeedback;
  formEl('fbSend').onclick = sendFeedback;
  formEl('fbOverlay').onclick = e => { if (e.target.id === 'fbOverlay') closeFeedback(); };
  $$('#fbCat button').forEach(b => b.onclick = () => setCat(b.dataset.v));
  formEl('fbText').oninput = () => { counter(); if (FB.confirmed) { FB.confirmed = false; formEl('fbWarn').classList.add('hidden'); formEl('fbSend').textContent = 'Senden'; } };
  formEl('fbCtx').onchange = e => formEl('fbCtxList').classList.toggle('off', !e.target.checked);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !formEl('fbOverlay').classList.contains('hidden')) closeFeedback(); });
}
