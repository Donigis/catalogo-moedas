/* ponte-servidor.js — "Ponte" PC ↔ celular pela rede local (Wi-Fi). Sem dependências externas.
 *
 * O computador abre um servidor HTTP na rede local. O celular lê o QR Code (ou digita o endereço),
 * recebe o aplicativo/catálogo e troca arquivos e dados com o computador.
 *
 * Segurança:
 *  - todas as rotas /api/* (exceto /api/info) exigem o código de pareamento (header X-Ponte-Token ou ?t=);
 *  - o código muda a cada início da ponte e pode ser renovado ("Gerar novo código");
 *  - bloqueio temporário após várias tentativas erradas (anti-adivinhação);
 *  - só serve arquivos estáticos de uma lista fixa (index.html, css/, js/, assets/);
 *  - nomes de arquivo recebidos são saneados; nada sai das duas pastas de transferência;
 *  - tráfego em HTTP puro: use só em rede Wi-Fi confiável (casa/escritório), nunca em Wi-Fi público.
 *
 * Os dados do catálogo ficam no navegador/Electron (IndexedDB). Por isso o servidor não os lê:
 * ele pede à janela do app, através de `provedor(op, args)`, que faz o trabalho.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

const PROTOCOLO = 1;
const APP_ID = 'catalogo-numismatico-br';
const PORTA_PADRAO = 47831;
const LIMITE_JSON = 64 * 1024 * 1024;
const LIMITE_IMAGEM = 48 * 1024 * 1024;
const LIMITE_ARQUIVO = 4 * 1024 * 1024 * 1024;
const TEMPO_PROVEDOR = 60000;

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};
const ESTATICOS_RAIZ = new Set(['index.html', 'manifest.webmanifest']);
const ESTATICOS_PASTAS = new Set(['css', 'js', 'assets']);

/* ---------- utilidades ---------- */
function nomeSeguro(nome) {
  let n = String(nome == null ? '' : nome);
  try { n = n.normalize('NFC'); } catch (e) { /* ignora */ }
  n = n.replace(/\\/g, '/').split('/').pop();
  n = n.replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/[^\p{L}\p{N} ._()\-+]/gu, '_');
  n = n.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '').replace(/_{3,}/g, '__');
  if (n.length > 120) { const ext = path.extname(n).slice(0, 12); n = n.slice(0, 120 - ext.length) + ext; }
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) n = 'arquivo' + (n ? '_' + n : '');
  return n;
}

async function abrirUnico(pasta, nome) {
  const ext = path.extname(nome);
  const base = nome.slice(0, nome.length - ext.length);
  for (let i = 1; i < 10000; i++) {
    const tentativa = i === 1 ? nome : `${base} (${i})${ext}`;
    const destino = path.join(pasta, tentativa);
    try {
      const fh = await fsp.open(destino, 'wx');
      return { fh, destino, nome: tentativa };
    } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('Não foi possível criar um nome livre para o arquivo.');
}

function ipsLocais() {
  const lista = [];
  const ifs = os.networkInterfaces();
  Object.keys(ifs).forEach((nome) => (ifs[nome] || []).forEach((i) => {
    if (i.family !== 'IPv4' || i.internal) return;
    const [a, b] = i.address.split('.').map(Number);
    const privado = a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
    const linkLocal = a === 169 && b === 254;
    if (linkLocal) return;
    lista.push({ ip: i.address, interface: nome, privado });
  }));
  lista.sort((x, y) => Number(y.privado) - Number(x.privado));
  return lista;
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
function iguais(a, b) { return crypto.timingSafeEqual(sha(a), sha(b)); }
function gerarToken() { return crypto.randomBytes(16).toString('base64url'); }

class LimiteBytes extends Transform {
  constructor(max) { super(); this.max = max; this.n = 0; }
  _transform(chunk, enc, cb) {
    this.n += chunk.length;
    if (this.n > this.max) return cb(Object.assign(new Error('Arquivo maior que o limite permitido.'), { codigo: 413 }));
    cb(null, chunk);
  }
}

/* ---------- ponte ---------- */
function criarPonte(opcoes) {
  const cfg = Object.assign({ pastaTransferencia: null, raizApp: null, provedor: null, nomeComputador: os.hostname(), versao: '0.0.0', aoEvento: () => {} }, opcoes || {});
  if (!cfg.pastaTransferencia) throw new Error('pastaTransferencia é obrigatória');
  const pastaEntrada = path.join(cfg.pastaTransferencia, 'Do celular');
  const pastaSaida = path.join(cfg.pastaTransferencia, 'Para o celular');

  let servidor = null;
  let porta = 0;
  let token = gerarToken();
  const sockets = new Set();
  const dispositivos = new Map();
  const falhas = new Map();   // ip → { n, ate }
  const eventos = [];

  function emitir(ev) {
    ev.quando = new Date().toISOString();
    eventos.push(ev); if (eventos.length > 200) eventos.shift();
    try { cfg.aoEvento(ev); } catch (e) { /* o app pode ter fechado */ }
  }

  const ipDe = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');

  function cabecalhosBase(res, extra) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'X-Ponte-Token, X-Dispositivo, X-Dispositivo-Nome, X-Imagem-Meta, X-Nome-Arquivo, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'X-Imagem-Meta, Content-Disposition');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (extra) Object.keys(extra).forEach((k) => res.setHeader(k, extra[k]));
  }
  function json(res, status, obj) {
    const corpo = Buffer.from(JSON.stringify(obj));
    cabecalhosBase(res, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': corpo.length, 'Cache-Control': 'no-store' });
    res.writeHead(status); res.end(corpo);
  }
  const erro = (res, status, msg) => json(res, status, { ok: false, erro: msg });

  function lerCorpo(req, limite) {
    return new Promise((resolve, reject) => {
      const partes = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > limite) { reject(Object.assign(new Error('Corpo da requisição grande demais.'), { codigo: 413 })); req.destroy(); } else partes.push(c); });
      req.on('end', () => resolve(Buffer.concat(partes)));
      req.on('error', reject);
    });
  }

  function autenticar(req, url) {
    const ip = ipDe(req);
    const f = falhas.get(ip) || { n: 0, ate: 0 };
    if (f.ate > Date.now()) return { ok: false, status: 429, msg: 'Muitas tentativas. Aguarde um minuto.' };
    const t = req.headers['x-ponte-token'] || url.searchParams.get('t') || '';
    if (t && iguais(t, token)) { falhas.delete(ip); return { ok: true }; }
    f.n++;
    if (f.n >= 10) { f.ate = Date.now() + 60000; f.n = 0; }
    falhas.set(ip, f);
    return { ok: false, status: 401, msg: 'Código de pareamento inválido.' };
  }

  function registrarDispositivo(req) {
    const ip = ipDe(req);
    const id = String(req.headers['x-dispositivo'] || ip).slice(0, 64);
    let nome = '';
    try { nome = decodeURIComponent(String(req.headers['x-dispositivo-nome'] || '')); } catch (e) { nome = ''; }
    let d = dispositivos.get(id);
    const novo = !d;
    if (!d) { d = { id, nome: nome.slice(0, 60) || 'Celular', ip, desde: new Date().toISOString(), acoes: 0 }; dispositivos.set(id, d); }
    if (nome) d.nome = nome.slice(0, 60);
    d.ip = ip; d.ultimo = new Date().toISOString(); d.acoes++;
    if (novo) emitir({ tipo: 'dispositivo-conectado', dispositivo: d.nome, ip });
    return d;
  }

  async function chamarProvedor(op, args) {
    if (!cfg.provedor) throw Object.assign(new Error('O catálogo não está pronto.'), { codigo: 503 });
    let temp;
    const limite = new Promise((_, rej) => { temp = setTimeout(() => rej(Object.assign(new Error('O catálogo demorou demais para responder.'), { codigo: 504 })), TEMPO_PROVEDOR); });
    try { return await Promise.race([cfg.provedor(op, args || {}), limite]); }
    finally { clearTimeout(temp); }
  }

  async function listarPasta(pasta) {
    await fsp.mkdir(pasta, { recursive: true });
    const nomes = await fsp.readdir(pasta);
    const itens = [];
    for (const nome of nomes) {
      if (nome.startsWith('.')) continue;
      try {
        const st = await fsp.stat(path.join(pasta, nome));
        if (st.isFile()) itens.push({ nome, tamanho: st.size, modificado: st.mtime.toISOString() });
      } catch (e) { /* arquivo sumiu */ }
    }
    itens.sort((a, b) => b.modificado.localeCompare(a.modificado));
    return itens;
  }
  const pastaDe = (qual) => (qual === 'entrada' ? pastaEntrada : qual === 'saida' ? pastaSaida : null);

  /* ---------- arquivos estáticos (o app em si, para o navegador do celular) ---------- */
  async function servirEstatico(req, res, url) {
    if (!cfg.raizApp) return erro(res, 404, 'Não encontrado.');
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (rel === '') rel = 'index.html';
    const partes = rel.split('/');
    if (partes.some((p) => p === '..' || p === '' || p.startsWith('.'))) return erro(res, 404, 'Não encontrado.');
    const permitido = partes.length === 1 ? ESTATICOS_RAIZ.has(partes[0]) : ESTATICOS_PASTAS.has(partes[0]);
    if (!permitido) return erro(res, 404, 'Não encontrado.');
    const ext = path.extname(rel).toLowerCase();
    if (!TIPOS[ext]) return erro(res, 404, 'Não encontrado.');
    const completo = path.resolve(cfg.raizApp, ...partes);
    if (!completo.startsWith(path.resolve(cfg.raizApp) + path.sep)) return erro(res, 404, 'Não encontrado.');
    let st;
    try { st = await fsp.stat(completo); } catch (e) { return erro(res, 404, 'Não encontrado.'); }
    if (!st.isFile()) return erro(res, 404, 'Não encontrado.');
    cabecalhosBase(res, { 'Content-Type': TIPOS[ext], 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    res.writeHead(200);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(completo).pipe(res);
  }

  /* ---------- API ---------- */
  async function api(req, res, url) {
    const rota = url.pathname.replace(/^\/api\/?/, '');
    const seg = rota.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } });

    if (seg[0] === 'info' && req.method === 'GET') {
      return json(res, 200, { ok: true, app: APP_ID, protocolo: PROTOCOLO, versao: cfg.versao, computador: cfg.nomeComputador, precisaCodigo: true });
    }

    const aut = autenticar(req, url);
    if (!aut.ok) return erro(res, aut.status, aut.msg);
    const disp = registrarDispositivo(req);

    if (seg[0] === 'parear' && req.method === 'POST') {
      return json(res, 200, { ok: true, protocolo: PROTOCOLO, computador: cfg.nomeComputador, dispositivoId: disp.id });
    }
    if (seg[0] === 'manifesto' && req.method === 'GET') return json(res, 200, { ok: true, manifesto: await chamarProvedor('manifesto') });
    if (seg[0] === 'periodo' && seg[1] && req.method === 'GET') return json(res, 200, { ok: true, pacote: await chamarProvedor('periodo', { id: seg[1] }) });
    if (seg[0] === 'periodo' && req.method === 'POST') {
      const pacote = JSON.parse((await lerCorpo(req, LIMITE_JSON)).toString('utf8'));
      const rel = await chamarProvedor('importarPeriodo', { pacote });
      emitir({ tipo: 'dados-recebidos', o_que: 'período', detalhe: pacote && pacote.periodo && pacote.periodo.nome, dispositivo: disp.nome });
      return json(res, 200, { ok: true, relatorio: rel });
    }
    if (seg[0] === 'colecao' && req.method === 'GET') return json(res, 200, { ok: true, colecao: await chamarProvedor('colecao') });
    if (seg[0] === 'colecao' && req.method === 'POST') {
      const lista = JSON.parse((await lerCorpo(req, LIMITE_JSON)).toString('utf8'));
      const rel = await chamarProvedor('mesclarColecao', { lista });
      emitir({ tipo: 'dados-recebidos', o_que: 'coleção', detalhe: (rel && rel.aplicados) + ' registro(s)', dispositivo: disp.nome });
      return json(res, 200, { ok: true, relatorio: rel });
    }
    if (seg[0] === 'imagem' && seg[1] && req.method === 'GET') {
      const r = await chamarProvedor('imagem', { id: seg[1] });
      if (!r || !r.bytes) return erro(res, 404, 'Foto não encontrada.');
      const bytes = Buffer.from(r.bytes);
      cabecalhosBase(res, { 'Content-Type': (r.meta && r.meta.tipoMime) || 'application/octet-stream', 'Content-Length': bytes.length, 'X-Imagem-Meta': Buffer.from(JSON.stringify(r.meta || {})).toString('base64'), 'Cache-Control': 'no-store' });
      res.writeHead(200); return res.end(bytes);
    }
    if (seg[0] === 'imagem' && seg[1] && req.method === 'PUT') {
      let meta = {};
      try { meta = JSON.parse(Buffer.from(String(req.headers['x-imagem-meta'] || ''), 'base64').toString('utf8')); } catch (e) { return erro(res, 400, 'Cabeçalho X-Imagem-Meta inválido.'); }
      const bytes = await lerCorpo(req, LIMITE_IMAGEM);
      const rel = await chamarProvedor('gravarImagem', { id: seg[1], meta, bytes });
      if (rel && rel.gravada) emitir({ tipo: 'foto-recebida', id: seg[1], dispositivo: disp.nome });
      return json(res, 200, { ok: true, relatorio: rel });
    }

    if (seg[0] === 'arquivos') {
      const pasta = pastaDe(seg[1]);
      if (!pasta) return erro(res, 404, 'Rota inexistente.');
      if (req.method === 'GET' && !seg[2]) return json(res, 200, { ok: true, arquivos: await listarPasta(pasta) });
      if (req.method === 'GET' && seg[2]) {
        if (seg[1] !== 'saida') return erro(res, 403, 'Somente a pasta "Para o celular" pode ser baixada.');
        const nome = nomeSeguro(seg[2]);
        if (nome !== seg[2]) return erro(res, 404, 'Arquivo não encontrado.');
        const completo = path.join(pasta, nome);
        let st; try { st = await fsp.stat(completo); } catch (e) { return erro(res, 404, 'Arquivo não encontrado.'); }
        if (!st.isFile()) return erro(res, 404, 'Arquivo não encontrado.');
        cabecalhosBase(res, { 'Content-Type': TIPOS[path.extname(nome).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(nome), 'Cache-Control': 'no-store' });
        res.writeHead(200);
        await pipeline(fs.createReadStream(completo), res).catch(() => {});
        emitir({ tipo: 'arquivo-baixado', nome, dispositivo: disp.nome });
        return;
      }
      if (req.method === 'POST' && seg[1] === 'entrada') {
        let nomeBruto = req.headers['x-nome-arquivo'] || url.searchParams.get('nome') || 'arquivo';
        try { nomeBruto = decodeURIComponent(String(nomeBruto)); } catch (e) { /* mantém */ }
        const declarado = Number(req.headers['content-length'] || 0);
        if (declarado > LIMITE_ARQUIVO) return erro(res, 413, 'Arquivo maior que o limite permitido.');
        await fsp.mkdir(pastaEntrada, { recursive: true });
        const { fh, destino, nome } = await abrirUnico(pastaEntrada, nomeSeguro(nomeBruto));
        let gravados = 0;
        try {
          const saida = fh.createWriteStream();
          const contador = new LimiteBytes(LIMITE_ARQUIVO);
          await pipeline(req, contador, saida);
          gravados = contador.n;
        } catch (e) {
          await fsp.unlink(destino).catch(() => {});
          throw e;
        }
        emitir({ tipo: 'arquivo-recebido', nome, tamanho: gravados, dispositivo: disp.nome });
        return json(res, 200, { ok: true, nome, tamanho: gravados });
      }
    }
    return erro(res, 404, 'Rota inexistente.');
  }

  async function tratar(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      if (req.method === 'OPTIONS') { cabecalhosBase(res, { 'Access-Control-Max-Age': '600' }); res.writeHead(204); return res.end(); }
      if (url.pathname.startsWith('/api/') || url.pathname === '/api') return await api(req, res, url);
      if (req.method === 'GET' || req.method === 'HEAD') return await servirEstatico(req, res, url);
      return erro(res, 405, 'Método não permitido.');
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      const status = e.codigo || (e instanceof SyntaxError ? 400 : 500);
      erro(res, status, e instanceof SyntaxError ? 'JSON inválido.' : (e.message || 'Erro interno.'));
    }
  }

  /* ---------- controle ---------- */
  function urls() {
    return ipsLocais().map((i) => ({ ip: i.ip, interface: i.interface, privado: i.privado, url: `http://${i.ip}:${porta}/?ponte=${token}` }));
  }
  function estado() {
    return {
      rodando: !!servidor, porta, token, protocolo: PROTOCOLO, computador: cfg.nomeComputador,
      urls: servidor ? urls() : [],
      dispositivos: Array.from(dispositivos.values()),
      pastas: { entrada: pastaEntrada, saida: pastaSaida, raiz: cfg.pastaTransferencia },
      eventos: eventos.slice(-30)
    };
  }

  async function iniciar(portaDesejada) {
    if (servidor) return estado();
    await fsp.mkdir(pastaEntrada, { recursive: true });
    await fsp.mkdir(pastaSaida, { recursive: true });
    token = gerarToken();
    dispositivos.clear(); falhas.clear();
    const inicio = Number(portaDesejada) || PORTA_PADRAO;
    for (let p = inicio; p < inicio + 25; p++) {
      try {
        await new Promise((resolve, reject) => {
          const s = http.createServer((req, res) => { tratar(req, res); });
          s.requestTimeout = 0; s.headersTimeout = 30000; s.keepAliveTimeout = 5000;
          s.on('connection', (sock) => { sockets.add(sock); sock.on('close', () => sockets.delete(sock)); });
          s.once('error', reject);
          s.listen(p, '0.0.0.0', () => { s.removeListener('error', reject); servidor = s; porta = p; resolve(); });
        });
        break;
      } catch (e) { if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e; }
    }
    if (!servidor) throw new Error('Nenhuma porta livre foi encontrada para a ponte.');
    emitir({ tipo: 'ponte-iniciada', porta });
    return estado();
  }

  async function parar() {
    if (!servidor) return estado();
    const s = servidor; servidor = null;
    sockets.forEach((k) => k.destroy());
    await new Promise((r) => s.close(() => r()));
    dispositivos.clear();
    emitir({ tipo: 'ponte-parada' });
    return estado();
  }

  function novoToken() { token = gerarToken(); dispositivos.clear(); falhas.clear(); emitir({ tipo: 'novo-codigo' }); return estado(); }

  /** Copia arquivos do computador para a pasta que o celular enxerga ("Para o celular"). */
  async function colocarNaSaida(caminhos) {
    await fsp.mkdir(pastaSaida, { recursive: true });
    const copiados = [];
    for (const origem of caminhos) {
      const st = await fsp.stat(origem);
      if (!st.isFile()) continue;
      const { fh, destino, nome } = await abrirUnico(pastaSaida, nomeSeguro(path.basename(origem)));
      await fh.close();
      await fsp.copyFile(origem, destino);
      copiados.push({ nome, tamanho: st.size });
    }
    return copiados;
  }

  return {
    iniciar, parar, estado, novoToken, colocarNaSaida,
    listar: (qual) => { const p = pastaDe(qual); if (!p) throw new Error('Pasta inválida'); return listarPasta(p); },
    caminho: (qual, nome) => { const p = pastaDe(qual); if (!p) throw new Error('Pasta inválida'); const n = nomeSeguro(nome); if (n !== nome) throw new Error('Nome inválido'); return path.join(p, n); },
    pastas: { entrada: pastaEntrada, saida: pastaSaida }
  };
}

module.exports = { criarPonte, nomeSeguro, ipsLocais, PROTOCOLO, APP_ID, PORTA_PADRAO };
