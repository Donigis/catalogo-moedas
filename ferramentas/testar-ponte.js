#!/usr/bin/env node
/* Teste automático do servidor da Ponte (sem Electron): autenticação, estáticos, fotos, arquivos, segurança.
 * Uso: node ferramentas/testar-ponte.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarPonte, nomeSeguro } = require('../electron/ponte-servidor');

const raiz = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-'));
const eventos = [];
const imagens = new Map([['t1|anverso', { meta: { id: 't1|anverso', tipoMime: 'image/png', criado_em: '2026-01-01' }, bytes: Buffer.from([1, 2, 3, 4, 5]) }]]);
const recebidas = [];

const ponte = criarPonte({
  pastaTransferencia: tmp, raizApp: raiz, nomeComputador: 'PC-TESTE', versao: '9.9.9',
  aoEvento: (e) => eventos.push(e),
  provedor: async (op, args) => {
    if (op === 'manifesto') return { periodos: [], colecao: [], imagens: [...imagens.values()].map((x) => x.meta) };
    if (op === 'imagem') return imagens.get(args.id) || null;
    if (op === 'gravarImagem') { recebidas.push(args); return { gravada: true }; }
    if (op === 'importarPeriodo') return { ok: true, tipos: args.pacote.tipos.length };
    if (op === 'mesclarColecao') return { aplicados: args.lista.length };
    if (op === 'lento') await new Promise(() => {});
    throw new Error('op desconhecida ' + op);
  }
});

let n = 0;
const ok = (nome) => { n++; console.log('  ✓', nome); };

(async () => {
  assert.strictEqual(nomeSeguro('../../etc/passwd'), 'passwd'); ok('nomeSeguro tira caminhos');
  assert.strictEqual(nomeSeguro('C:\\Users\\x\\foto moeda.JPG'), 'foto moeda.JPG'); ok('nomeSeguro tira caminho do Windows');
  assert.strictEqual(nomeSeguro('...'), 'arquivo'); ok('nomeSeguro nome vazio');
  assert.ok(/^arquivo/.test(nomeSeguro('CON.txt'))); ok('nomeSeguro nome reservado');
  assert.ok(!/[<>:"|?*]/.test(nomeSeguro('a<b>c:d|e?.txt'))); ok('nomeSeguro caracteres proibidos');

  const est = await ponte.iniciar(47900);
  const base = `http://127.0.0.1:${est.porta}`;
  const T = est.token;
  const H = { 'X-Ponte-Token': T, 'X-Dispositivo': 'cel-1', 'X-Dispositivo-Nome': encodeURIComponent('Celular do Teste') };
  assert.ok(est.token.length >= 20); ok('token gerado (' + est.token.length + ' caracteres)');

  let r = await fetch(base + '/api/info'); let j = await r.json();
  assert.strictEqual(j.app, 'catalogo-numismatico-br'); assert.strictEqual(j.computador, 'PC-TESTE'); ok('/api/info sem código');

  r = await fetch(base + '/api/manifesto'); assert.strictEqual(r.status, 401); ok('rota protegida sem código → 401');
  r = await fetch(base + '/api/manifesto', { headers: { 'X-Ponte-Token': 'errado' } }); assert.strictEqual(r.status, 401); ok('código errado → 401');
  r = await fetch(base + '/api/manifesto?t=' + T); assert.strictEqual(r.status, 200); ok('código por ?t=');
  r = await fetch(base + '/api/manifesto', { headers: H }); j = await r.json(); assert.strictEqual(j.manifesto.imagens.length, 1); ok('manifesto via provedor');

  r = await fetch(base + '/api/parear', { method: 'POST', headers: H }); j = await r.json();
  assert.strictEqual(j.computador, 'PC-TESTE'); assert.strictEqual(ponte.estado().dispositivos.find((d) => d.id === 'cel-1').nome, 'Celular do Teste'); ok('pareamento registra dispositivo');

  r = await fetch(base + '/api/imagem/' + encodeURIComponent('t1|anverso'), { headers: H });
  assert.deepStrictEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3, 4, 5]);
  assert.strictEqual(JSON.parse(Buffer.from(r.headers.get('x-imagem-meta'), 'base64').toString()).id, 't1|anverso'); ok('baixar foto + metadados');
  r = await fetch(base + '/api/imagem/naoexiste', { headers: H }); assert.strictEqual(r.status, 404); ok('foto inexistente → 404');

  const meta = Buffer.from(JSON.stringify({ id: 'x|reverso', lado: 'reverso' })).toString('base64');
  r = await fetch(base + '/api/imagem/' + encodeURIComponent('x|reverso'), { method: 'PUT', headers: Object.assign({ 'X-Imagem-Meta': meta }, H), body: Buffer.from([9, 8, 7]) });
  assert.strictEqual((await r.json()).relatorio.gravada, true); assert.deepStrictEqual([...recebidas[0].bytes], [9, 8, 7]); ok('enviar foto');

  r = await fetch(base + '/api/periodo', { method: 'POST', headers: H, body: JSON.stringify({ periodo: { nome: 'P' }, tipos: [1, 2] }) });
  assert.strictEqual((await r.json()).relatorio.tipos, 2); ok('enviar período (JSON)');
  r = await fetch(base + '/api/periodo', { method: 'POST', headers: H, body: '{quebrado' }); assert.strictEqual(r.status, 400); ok('JSON inválido → 400');
  r = await fetch(base + '/api/colecao', { method: 'POST', headers: H, body: JSON.stringify([{ alvo: 'a' }, { alvo: 'b' }]) });
  assert.strictEqual((await r.json()).relatorio.aplicados, 2); ok('enviar coleção');

  // arquivos livres
  const conteudo = Buffer.alloc(300000, 7);
  r = await fetch(base + '/api/arquivos/entrada', { method: 'POST', headers: Object.assign({ 'X-Nome-Arquivo': encodeURIComponent('../../Moeda ção.jpg'), 'Content-Type': 'application/octet-stream' }, H), body: conteudo });
  j = await r.json(); assert.strictEqual(j.nome, 'Moeda ção.jpg'); assert.strictEqual(j.tamanho, 300000);
  assert.ok(fs.existsSync(path.join(ponte.pastas.entrada, 'Moeda ção.jpg'))); ok('upload de arquivo (nome saneado, sem sair da pasta)');
  r = await fetch(base + '/api/arquivos/entrada', { method: 'POST', headers: Object.assign({ 'X-Nome-Arquivo': 'Moeda ção.jpg' }, H), body: conteudo });
  assert.strictEqual((await r.json()).nome, 'Moeda ção (2).jpg'); ok('nome repetido ganha sufixo (2)');
  r = await fetch(base + '/api/arquivos/entrada', { headers: H }); assert.strictEqual((await r.json()).arquivos.length, 2); ok('listar recebidos');

  fs.writeFileSync(path.join(ponte.pastas.saida, 'pacote.json'), '{"a":1}');
  r = await fetch(base + '/api/arquivos/saida', { headers: H }); assert.strictEqual((await r.json()).arquivos[0].nome, 'pacote.json'); ok('listar "Para o celular"');
  r = await fetch(base + '/api/arquivos/saida/pacote.json', { headers: H }); assert.strictEqual(await r.text(), '{"a":1}');
  assert.ok(/attachment/.test(r.headers.get('content-disposition'))); ok('baixar arquivo do PC');
  r = await fetch(base + '/api/arquivos/saida/' + encodeURIComponent('../package.json'), { headers: H }); assert.strictEqual(r.status, 404); ok('download com ../ → 404');
  r = await fetch(base + '/api/arquivos/entrada/' + encodeURIComponent('Moeda ção.jpg'), { headers: H }); assert.strictEqual(r.status, 403); ok('não baixa da pasta "Do celular"');

  // estáticos
  r = await fetch(base + '/'); assert.strictEqual(r.status, 200); assert.ok(/text\/html/.test(r.headers.get('content-type'))); ok('serve index.html');
  r = await fetch(base + '/js/qr.js'); assert.strictEqual(r.status, 200); ok('serve js/qr.js');
  for (const bloqueado of ['/package.json', '/electron/main.js', '/dados/colonia-1500-1815.json', '/ferramentas/gerar-seed.js', '/node_modules/x.js', '/js/../package.json', '/%2e%2e/package.json', '/.git/config', '/js/.hidden.js']) {
    r = await fetch(base + bloqueado); assert.strictEqual(r.status, 404, bloqueado); }
  ok('arquivos fora da lista são bloqueados (9 tentativas)');
  r = await fetch(base + '/js/seed.js'); assert.strictEqual(r.status, 200); ok('serve js/seed.js');

  r = await fetch(base + '/api/manifesto', { method: 'OPTIONS' }); assert.strictEqual(r.status, 204); assert.strictEqual(r.headers.get('access-control-allow-origin'), '*'); ok('CORS preflight');

  // anti-adivinhação
  let ultimo = 0;
  for (let i = 0; i < 12; i++) { r = await fetch(base + '/api/manifesto', { headers: { 'X-Ponte-Token': 'chute' + i } }); ultimo = r.status; }
  assert.strictEqual(ultimo, 429); r = await fetch(base + '/api/manifesto', { headers: H }); assert.strictEqual(r.status, 429); ok('bloqueio após tentativas erradas (inclusive com código certo, por 1 min)');

  const novo = ponte.novoToken(); assert.notStrictEqual(novo.token, T); ok('novo código muda o token');
  assert.strictEqual(ponte.estado().dispositivos.length, 0); ok('novo código desconecta dispositivos');
  assert.ok(eventos.some((e) => e.tipo === 'arquivo-recebido') && eventos.some((e) => e.tipo === 'dispositivo-conectado')); ok('eventos emitidos');

  const copiados = await ponte.colocarNaSaida([path.join(raiz, 'package.json')]);
  assert.strictEqual(copiados[0].nome, 'package.json'); ok('colocarNaSaida copia arquivo do PC');

  await ponte.parar();
  await assert.rejects(fetch(base + '/api/info')); ok('parar encerra o servidor');
  console.log(`\n${n} verificações OK`);
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error('\n✗ FALHOU:', e); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
