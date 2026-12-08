#!/usr/bin/env node
/* Gera js/seed.js embutindo os pacotes de fábrica (dados/*.json).
 * Necessário porque navegadores bloqueiam fetch() de arquivos locais (file://).
 * Também atualiza exemplos/pacote-exemplos-de-fabrica.json.
 * Uso: node ferramentas/gerar-seed.js
 */
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const pasta = path.join(raiz, 'dados');
const arquivos = fs.readdirSync(pasta).filter((f) => f.endsWith('.json')).sort();
const versao = new Date().toISOString().slice(0, 10) + '-' + arquivos.length;
const pacotes = arquivos.map((f) => JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')));

const js = `/* seed.js — GERADO por ferramentas/gerar-seed.js a partir de dados/*.json. Não edite à mão.
 * Pacotes de fábrica: ${arquivos.join(', ')}
 */
(function () {
  'use strict';
  const PACOTES_FABRICA = ${JSON.stringify(pacotes)};

  /** Instala (mescla) todos os pacotes de fábrica. */
  async function instalar(modo) {
    const relatorios = [];
    for (const p of PACOTES_FABRICA) relatorios.push(await Dados.importarPacote(p, modo || 'mesclar'));
    return relatorios;
  }

  const VERSAO = '${versao}';

  /** Primeira execução: instala tudo. Versão nova do app: mescla (nunca apaga; edições suas vencem). */
  async function instalarSeVazio() {
    const vazio = (await DB.contar('periodos')) === 0;
    let atual = null;
    try { atual = localStorage.getItem('seedVersao'); } catch (e) { /* sem storage */ }
    if (!vazio && atual === VERSAO) return null;
    if (!vazio && atual === null && localStorage.getItem('seedInstalado') !== '1') { /* banco antigo sem marca: mescla */ }
    const r = await instalar('mesclar');
    try { localStorage.setItem('seedInstalado', '1'); localStorage.setItem('seedVersao', VERSAO); } catch (e) { /* ok */ }
    return r;
  }

  window.Seed = { VERSAO, PACOTES_FABRICA, instalar, instalarSeVazio };
})();
`;
fs.writeFileSync(path.join(raiz, 'js', 'seed.js'), js);
if (pacotes.length === 1) {
  fs.writeFileSync(path.join(raiz, 'exemplos', 'pacote-exemplos-de-fabrica.json'), JSON.stringify(pacotes[0], null, 2) + '\n');
}
console.log('seed.js gerado com', pacotes.length, 'pacote(s):', arquivos.join(', '));
