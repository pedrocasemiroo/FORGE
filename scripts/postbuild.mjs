// Pós-build: injeta versão e lista de pré-cache no service worker, adiciona CSP
// ao index.html e gera um manifesto de integridade (SHA-256) dos arquivos publicados.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(dist).map((p) => relative(dist, p).split('\\').join('/'));

// CSP: somente a própria origem + as duas APIs opcionais (desligadas por padrão).
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "connect-src 'self' https://world.openfoodfacts.org https://api.open-meteo.com", "worker-src 'self'", "manifest-src 'self'",
  "font-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');
const indexPath = join(dist, 'index.html');
let html = readFileSync(indexPath, 'utf8');
if (!html.includes('Content-Security-Policy')) {
  html = html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
  writeFileSync(indexPath, html);
}

const precache = ['./', ...files.filter((f) => f !== 'sw.js' && !f.endsWith('.map') && f !== 'integrity.json').map((f) => `./${f}`)];
const hash = createHash('sha256');
for (const f of files.filter((x) => x !== 'sw.js').sort()) hash.update(f).update(readFileSync(join(dist, f)));
const version = `${pkg.version}-${hash.digest('hex').slice(0, 10)}`;

const swPath = join(dist, 'sw.js');
const sw = readFileSync(swPath, 'utf8')
  .replace('__FORGE_VERSION__', version)
  .replace('/*__FORGE_PRECACHE__*/ []', JSON.stringify(precache));
writeFileSync(swPath, sw);

const integrity = Object.fromEntries(walk(dist).filter((p) => !p.endsWith('integrity.json')).map((p) => [relative(dist, p).split('\\').join('/'), createHash('sha256').update(readFileSync(p)).digest('hex')]));
writeFileSync(join(dist, 'integrity.json'), JSON.stringify({ version, generatedAt: new Date().toISOString(), files: integrity }, null, 1));
console.log(`postbuild: sw ${version}, ${precache.length} arquivos no pré-cache, CSP aplicada.`);
