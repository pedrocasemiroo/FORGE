// Relatório de manutenção (somente leitura). Não altera arquivos versionados.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const run = (cmd) => {
  try {
    return { ok: true, out: execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 600_000 }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};
const lines = [`## Relatório de manutenção — ${new Date().toISOString().slice(0, 10)}`, ''];

// 1. Integridade da base nutricional
const sums = readFileSync(resolve(root, 'data/raw/SHA256SUMS'), 'utf8').trim().split('\n');
const bad = sums.filter((l) => {
  const [hash, file] = l.split(/\s+/);
  return createHash('sha256').update(readFileSync(resolve(root, 'data/raw', file))).digest('hex') !== hash;
});
lines.push(`### Base nutricional (TACO/IBGE)`, bad.length ? `❌ Checksum divergente: ${bad.join(', ')}` : '✅ Arquivos íntegros (SHA-256 conferido).', '');

// 2. Testes
const types = run('npx tsc --noEmit');
const tests = run('npm run data --silent && npx vitest run --reporter=dot');
const summary = tests.out.split('\n').filter((l) => /Tests|Test Files/.test(l)).join(' · ');
lines.push('### Qualidade', `- Tipos: ${types.ok ? '✅' : '❌'}`, `- Testes: ${tests.ok ? '✅' : '❌'} ${summary.trim()}`, '');

// 3. Vulnerabilidades
const audit = run('npm audit --json');
try {
  const v = JSON.parse(audit.out).metadata?.vulnerabilities ?? {};
  lines.push('### Vulnerabilidades (npm audit)', `crítica ${v.critical ?? 0} · alta ${v.high ?? 0} · moderada ${v.moderate ?? 0} · baixa ${v.low ?? 0}`, '');
} catch {
  lines.push('### Vulnerabilidades', 'Não foi possível ler o resultado do npm audit.', '');
}

// 4. Dependências desatualizadas
const outdated = run('npm outdated --json');
try {
  const o = JSON.parse(outdated.out || '{}');
  const rows = Object.entries(o).map(([n, i]) => `| ${n} | ${i.current} | ${i.wanted} | ${i.latest} |`);
  lines.push('### Dependências', rows.length ? ['| pacote | atual | compatível | mais recente |', '|---|---|---|---|', ...rows].join('\n') : '✅ Tudo atualizado.', '');
} catch {
  lines.push('### Dependências', 'Não foi possível ler npm outdated.', '');
}

lines.push('---', 'Ações sugeridas exigem revisão humana. Este agente não faz merge, push ou publicação.');
console.log(lines.join('\n'));
