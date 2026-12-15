// Gera public/data/taco.json (base offline) a partir dos arquivos de dados em data/raw.
// Fonte: TACO 4ª ed. (NEPA/UNICAMP, 2011) e POF 2008-2009 (IBGE), via
// github.com/ianhudsonai/taco-br-mcp (MIT) ← github.com/brolesi/taco (MIT).
// Valores por 100 g de parte comestível. "Tr" (traço) vira 0 e é sinalizado em `tr`.
// Células sem valor publicado ficam null — nunca são inventadas.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const raw = path.join(root, 'data/raw');

// Verificação de integridade dos dados brutos
const sums = fs.readFileSync(path.join(raw, 'SHA256SUMS'), 'utf8').trim().split('\n');
for (const line of sums) {
  const [hash, file] = line.split(/\s+/);
  const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(raw, file))).digest('hex');
  if (actual !== hash) throw new Error(`Integridade falhou para ${file}`);
}

const F = JSON.parse(fs.readFileSync(path.join(raw, 'foods.json'), 'utf8'));
const H = JSON.parse(fs.readFileSync(path.join(raw, 'household.json'), 'utf8'));
const num = (v) => (v == null ? null : typeof v === 'object' ? 0 : v);
const isTrace = (v) => !!v && typeof v === 'object';

const measures = new Map(
  H.foods.map((f) => [f.taco_id, f.measures.map((m) => ({ n: m.measure, g: m.grams, d: m.source_description }))]),
);

const foods = F.foods.map((f) => {
  const n = f.nutrients;
  return {
    id: `taco-${f.id}`,
    name: f.name,
    cat: f.category,
    prep: f.preparation ?? null,
    kcal: num(n.energy_kcal),
    p: num(n.protein_g),
    f: num(n.lipids_g),
    c: num(n.carbohydrate_g),
    fib: num(n.dietary_fiber_g),
    na: num(n.sodium_mg),
    tr: ['protein_g', 'lipids_g', 'carbohydrate_g', 'dietary_fiber_g']
      .filter((k) => isTrace(n[k]))
      .map((k) => k[0])
      .join(''),
    m: measures.get(f.id) ?? [],
  };
});

const out = {
  meta: {
    version: 1,
    source: F.meta.source,
    basis: 'por 100 g de parte comestível',
    householdSource: H.meta.source,
    via: 'github.com/ianhudsonai/taco-br-mcp (MIT) ← github.com/brolesi/taco @ b800c910 (MIT); dados: NEPA/UNICAMP e IBGE',
    license:
      'TACO: "É permitida a reprodução total ou parcial do material, desde que seja citada a fonte." IBGE: reutilização permitida com citação da fonte.',
    count: foods.length,
  },
  foods,
};

fs.mkdirSync(path.join(root, 'public/data'), { recursive: true });
fs.writeFileSync(path.join(root, 'public/data/taco.json'), JSON.stringify(out));
console.log(`taco.json: ${foods.length} alimentos, ${measures.size} com medidas caseiras`);
