#!/usr/bin/env node
/* Valida pacotes de período com o MESMO validador usado pelo app (js/schema.js), sem dependências.
 * Uso: node ferramentas/validar-pacotes.js [arquivos.json...]   (padrão: dados/*.json e exemplos/*.json)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const raiz = path.join(__dirname, '..');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(raiz, 'js', 'schema.js'), 'utf8'), ctx);
const Schema = ctx.window.Schema;

let arquivos = process.argv.slice(2);
if (!arquivos.length) {
  for (const d of ['dados', 'exemplos']) {
    fs.readdirSync(path.join(raiz, d)).filter((f) => f.endsWith('.json')).forEach((f) => arquivos.push(path.join(raiz, d, f)));
  }
}
let falhas = 0;
for (const f of arquivos) {
  let p;
  try { p = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
  catch (e) { console.log('✗', f, '— JSON inválido:', e.message); falhas++; continue; }
  const v = Schema.validarPacote(p);
  const nT = Array.isArray(p.tipos) ? p.tipos.length : 0;
  console.log(v.ok ? '✓' : '✗', path.relative(raiz, f), `(${nT} tipos)`);
  v.erros.forEach((e) => console.log('   erro:', e));
  v.avisos.forEach((e) => console.log('   aviso:', e));
  if (!v.ok) falhas++;
}
process.exit(falhas ? 1 : 0);
