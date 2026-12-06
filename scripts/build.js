// Baut eine einzige, offline lauffähige HTML-Datei aus
//   src/index.html (Gerüst), src/styles.css, src/js/ (ES-Module, Einstieg src/js/app.js)
// und den eingebetteten Bibliotheken SheetJS und Chart.js. Die Module bündelt esbuild.
// Aufruf: npm install && npm run build
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const OUT = path.join(root, 'Personalplanung_IuI.html');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const safe = s => s.replace(/<\/script/gi, '<\\/script');

function put(text, marker, content, where) {
  const re = marker instanceof RegExp ? marker : null;
  if (re ? !re.test(text) : !text.includes(marker)) throw new Error(`Platzhalter ${marker} fehlt in ${where}`);
  return text.replace(marker, () => content);
}

/** Module mit esbuild zu einem Skript bündeln. Gemeinsame Einstellungen für Build und Tests. */
function bundle(options) {
  const res = esbuild.buildSync(Object.assign({
    bundle: true, write: false, format: 'iife', charset: 'utf8', legalComments: 'none', logLevel: 'silent',
    target: 'es2020',
  }, options));
  return res.outputFiles[0].text;
}

/** Adresse des Feedback-Dienstes aus feedback.config.json („url“); die Umgebungsvariable FEEDBACK_URL hat Vorrang
 *  (nur für lokale Tests). Leer = kein Feedback-Dienst, die Anwendung bleibt ganz ohne Netzwerkzugriff.
 *  Erlaubt ist nur https:// – http:// ausschließlich für localhost/127.0.0.1 (Tests). */
function feedbackUrl() {
  let url = process.env.FEEDBACK_URL;
  if (url == null) { try { url = JSON.parse(read('feedback.config.json')).url; } catch (e) { url = ''; } }
  url = String(url || '').trim();
  if (!url) return '';
  const u = new URL(url);
  const local = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) throw new Error('Die Feedback-Adresse muss mit https:// beginnen: ' + url);
  return u.href;
}

/** Anwendungsskript (alle Module ab src/js/app.js) mit eingebetteten Demodaten und der Feedback-Adresse. */
function appScript() {
  const demo = fs.readFileSync(path.join(root, 'testdaten/Testdaten_Personalplanung.xlsx')).toString('base64');
  const js = bundle({entryPoints: [path.join(root, 'src/js/app.js')]});
  const withDemo = put(js, /(['"])\/\*DEMO_XLSX_B64\*\/\1/, "'" + demo + "'", 'src/js/main.js');
  return put(withDemo, /(['"])\/\*FEEDBACK_URL\*\/\1/, JSON.stringify(feedbackUrl()), 'src/js/feedback.js');
}

function buildHtml() {
  let html = read('src/index.html');
  const fb = feedbackUrl();   // Netzwerk nur zum Feedback-Dienst – und nur, wenn einer eingetragen ist
  if (fb) html = put(html, /connect-src 'none'(?=; form-action)/, 'connect-src ' + new URL(fb).origin, 'src/index.html CSP');
  html = put(html, '<style>/*CSS*/</style>', '<style>\n' + read('src/styles.css') + '</style>', 'src/index.html');
  html = put(html, '<script>/*XLSX*/</script>', '<script>' + safe(read('node_modules/xlsx/dist/xlsx.core.min.js')) + '</script>', 'src/index.html');
  html = put(html, '<script>/*CHARTJS*/</script>', '<script>' + safe(read('node_modules/chart.js/dist/chart.umd.js')) + '</script>', 'src/index.html');
  html = put(html, '<script>/*APP*/</script>', '<script>\n' + safe(appScript()) + '</script>', 'src/index.html');
  return html;
}

if (require.main === module) {
  const html = buildHtml();
  fs.writeFileSync(OUT, html);
  console.log('Personalplanung_IuI.html geschrieben,', (html.length / 1024).toFixed(0), 'KB');
}

module.exports = {buildHtml, appScript, bundle, feedbackUrl, OUT};
