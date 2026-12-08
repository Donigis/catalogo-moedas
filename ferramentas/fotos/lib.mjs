/* lib.mjs — funções comuns às ferramentas de fotos com IA.
 *
 * - lê o catálogo (backup do app ou pacotes de período);
 * - conversa com o Claude (visão + resposta em JSON garantido por schema);
 * - prepara, recorta e grava imagens (sharp);
 * - mantém o manifesto fotos-ia/manifesto.json (permite parar e continuar depois).
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import Anthropic from '@anthropic-ai/sdk';

export const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.join(AQUI, '..', '..');

/* ---------- argumentos de linha de comando ---------- */
/** --chave valor | --flag  →  { chave: 'valor', flag: true, _: [posicionais] } */
export function lerArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2);
    if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[k] = argv[++i];
    else out[k] = true;
  }
  return out;
}

/* ---------- Schema do app (mesmo validador e mesma chave de data) ---------- */
let _schema = null;
export function Schema() {
  if (_schema) return _schema;
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'schema.js'), 'utf8'), ctx);
  _schema = ctx.window.Schema;
  return _schema;
}

export const alvoTipo = (t) => t.id;
export const alvoData = (t, d) => t.id + '#data:' + Schema().chaveData(d);
export const alvoVar = (t, v) => t.id + '#var:' + v.id;

export function lerJSON(arq) {
  return JSON.parse(fs.readFileSync(arq, 'utf8').replace(/^﻿/, ''));
}
export function gravarJSON(arq, obj, compacto) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, JSON.stringify(obj, null, compacto ? 0 : 2));
}

/**
 * Carrega o catálogo. Preferência: --backup (tem TODOS os períodos que estão no app).
 * Sem backup, usa os pacotes passados em --pacotes (separados por vírgula) ou dados/*.json.
 * Retorna { periodos, tipos, imagensExistentes:Set<"alvo|lado">, backup|null }.
 */
export function carregarCatalogo(args) {
  if (args.backup) {
    const b = lerJSON(args.backup);
    if (b.formato !== 'catalogo-numismatico-br/backup') throw new Error(args.backup + ' não é um backup do catálogo (Mais → Backup completo).');
    return {
      periodos: b.periodos || [],
      tipos: b.tipos || [],
      imagensExistentes: new Map((b.imagens || []).map((i) => [i.id, i])),
      backup: b
    };
  }
  let arquivos = typeof args.pacotes === 'string' ? args.pacotes.split(',') : null;
  if (!arquivos) {
    const pasta = path.join(RAIZ, 'dados');
    arquivos = fs.readdirSync(pasta).filter((f) => f.endsWith('.json')).map((f) => path.join(pasta, f));
  }
  const periodos = [], tipos = [];
  for (const f of arquivos) {
    const p = lerJSON(f);
    const v = Schema().validarPacote(p);
    if (!v.ok) throw new Error(f + ' inválido: ' + v.erros.slice(0, 3).join('; '));
    periodos.push(Object.assign({}, p.periodo, { fontes: p.fontes || [], aviso_metodologico: p.aviso_metodologico, versao_pacote: p.versao_pacote, versao_schema: p.versao_schema }));
    p.tipos.forEach((t) => tipos.push(Object.assign({}, t, { periodoId: p.periodo.id })));
  }
  return { periodos, tipos, imagensExistentes: new Map(), backup: null };
}

/** Filtra tipos por --periodo (id ou parte do nome) e --tipo (id ou parte). */
export function filtrarTipos(cat, args) {
  let ts = cat.tipos;
  if (args.periodo) {
    const q = semAcento(args.periodo);
    const ids = new Set(cat.periodos.filter((p) => p.id === args.periodo || semAcento(p.nome).includes(q) || p.id.includes(q)).map((p) => p.id));
    ts = ts.filter((t) => ids.has(t.periodoId));
  }
  if (args.tipo) ts = ts.filter((t) => t.id === args.tipo || t.id.includes(args.tipo));
  return ts;
}

export function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/* ---------- pasta de saída e manifesto ---------- */
export function pastaSaida(args) {
  return path.resolve(args.saida || path.join(process.cwd(), 'fotos-ia'));
}

export function abrirManifesto(pasta) {
  const arq = path.join(pasta, 'manifesto.json');
  const m = fs.existsSync(arq) ? lerJSON(arq) : { formato: 'catalogo-numismatico-br/manifesto-fotos-ia', versao: 1, itens: [], processados: { referencias: {}, minhas: {} } };
  m.processados = m.processados || { referencias: {}, minhas: {} };
  m.processados.referencias = m.processados.referencias || {};
  m.processados.minhas = m.processados.minhas || {};
  m.salvar = () => { const c = Object.assign({}, m); delete c.salvar; gravarJSON(arq, c); };
  return m;
}

/* ---------- imagens ---------- */

/** Abre a imagem já girada conforme o EXIF do celular. Retorna { buf, w, h }. */
export async function abrirImagem(entrada) {
  const buf = await sharp(entrada).rotate().toBuffer();
  const meta = await sharp(buf).metadata();
  return { buf, w: meta.width, h: meta.height };
}

/** Reduz para mandar ao Claude (dentro dos limites do modelo, então as coordenadas voltam nesta escala). */
export async function paraClaude(img, ladoMax = 1400) {
  const escala = Math.min(1, ladoMax / Math.max(img.w, img.h));
  const w = Math.max(1, Math.round(img.w * escala)), h = Math.max(1, Math.round(img.h * escala));
  const buf = await sharp(img.buf).resize(w, h).jpeg({ quality: 85 }).toBuffer();
  return { buf, w, h, escala, mime: 'image/jpeg' };
}

/** Recorta pela caixa (em pixels da imagem enviada ao Claude) com margem, e grava JPEG. */
export async function recortarESalvar(img, enviada, caixa, destino, ladoMax = 1800) {
  let pipeline = sharp(img.buf);
  if (caixa && caixa.x1 > caixa.x0 && caixa.y1 > caixa.y0) {
    const f = 1 / enviada.escala;
    let x0 = caixa.x0 * f, y0 = caixa.y0 * f, x1 = caixa.x1 * f, y1 = caixa.y1 * f;
    const m = 0.04 * Math.max(x1 - x0, y1 - y0);
    x0 = Math.max(0, Math.floor(x0 - m)); y0 = Math.max(0, Math.floor(y0 - m));
    x1 = Math.min(img.w, Math.ceil(x1 + m)); y1 = Math.min(img.h, Math.ceil(y1 + m));
    const area = (x1 - x0) * (y1 - y0);
    // ignora caixas absurdas (menos de 2% da foto)
    if (x1 - x0 > 20 && y1 - y0 > 20 && area > 0.02 * img.w * img.h) {
      pipeline = sharp(await sharp(img.buf).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).toBuffer());
    }
  }
  const buf = await pipeline.resize({ width: ladoMax, height: ladoMax, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, buf);
  return destino;
}

export function hashArquivo(arq) {
  const st = fs.statSync(arq);
  return crypto.createHash('sha1').update(path.basename(arq) + '|' + st.size + '|' + st.mtimeMs).digest('hex').slice(0, 16);
}

export async function baixar(url, headers = {}) {
  for (let tentativa = 0; ; tentativa++) {
    const r = await fetch(url, { headers: Object.assign({ 'User-Agent': USER_AGENT }, headers) });
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    // 429 = o site pediu calma (muitos downloads seguidos): espera e tenta de novo
    if ((r.status === 429 || r.status >= 500) && tentativa < 3) {
      const espera = Number(r.headers.get('retry-after')) || 4 * (tentativa + 1);
      await new Promise((ok) => setTimeout(ok, Math.min(espera, 30) * 1000));
      continue;
    }
    throw new Error('HTTP ' + r.status + ' em ' + url);
  }
}
export const USER_AGENT = 'CatalogoNumismaticoBR/1.1 (catalogo pessoal offline)';

/* ---------- Claude ---------- */
const PRECO = { 'claude-opus-5-5': [4, 20] }; // US$ por milhão de tokens (entrada, saída)
export const uso = { entrada: 0, saida: 0, chamadas: 0, modelo: null };

let _cliente = null;
function cliente() {
  // Credenciais: ANTHROPIC_API_KEY, ou o login feito com "ant auth login".
  if (!_cliente) _cliente = new Anthropic();
  return _cliente;
}

/**
 * Pergunta ao Claude com imagens e recebe JSON validado pelo schema.
 * @returns objeto, ou null se o modelo recusar / não responder.
 */
async function perguntarClaude({ sistema, imagens = [], texto, schema, args = {} }) {
  const modelo = nomeModelo(args);
  uso.modelo = modelo;
  const content = [];
  imagens.forEach((im, i) => {
    if (im.rotulo) content.push({ type: 'text', text: im.rotulo });
    content.push({ type: 'image', source: { type: 'base64', media_type: im.mime || 'image/jpeg', data: im.buf.toString('base64') } });
  });
  content.push({ type: 'text', text: texto });

  const pedido = {
    model: modelo,
    max_tokens: 16000,
    system: sistema,
    output_config: { effort: args.esforco || 'medium', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content }]
  };
  let resp;
  if (!args['sem-fallback'] && /^claude-(opus-5|fable|sonnet-5-5)/.test(modelo)) {
    // Se o modelo principal recusar por engano, a API refaz o pedido num modelo de reserva.
    resp = await cliente().beta.messages.create(Object.assign({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, pedido));
  } else {
    resp = await cliente().messages.create(pedido);
  }
  uso.chamadas++;
  uso.entrada += (resp.usage && resp.usage.input_tokens) || 0;
  uso.saida += (resp.usage && resp.usage.output_tokens) || 0;
  if (resp.stop_reason === 'refusal' || resp.stop_reason === 'max_tokens') return null;
  const bloco = resp.content.find((b) => b.type === 'text');
  if (!bloco) return null;
  try { return JSON.parse(bloco.text); } catch { return null; }
}

/* ---------- Escolha do provedor de IA: Claude (Anthropic) ou Gemini (Google) ----------
 * Use --provedor claude|gemini, ou a variável IA_PROVEDOR.
 * Sem nenhum dos dois, usa Gemini só se houver GEMINI_API_KEY e não houver ANTHROPIC_API_KEY.
 * Modelo: --modelo, ou as variáveis CLAUDE_MODELO / GEMINI_MODELO.
 */
export function provedor(args = {}) {
  const p = String(args.provedor || process.env.IA_PROVEDOR || '').toLowerCase();
  if (p === 'gemini' || p === 'google') return 'gemini';
  if (p === 'claude' || p === 'anthropic') return 'claude';
  if (p) throw new Error('Provedor desconhecido: "' + p + '". Use claude ou gemini.');
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) && !process.env.ANTHROPIC_API_KEY ? 'gemini' : 'claude';
}

export function nomeModelo(args = {}) {
  if (args.modelo) return args.modelo;
  return provedor(args) === 'gemini'
    ? (process.env.GEMINI_MODELO || 'gemini-3.5-flash-lite')
    : (process.env.CLAUDE_MODELO || 'claude-opus-5-5');
}

/** Pergunta à IA escolhida com imagens e recebe JSON. Devolve null se não houver resposta aproveitável. */
export async function perguntarJSON(opcoes) {
  return provedor(opcoes.args || {}) === 'gemini' ? perguntarGemini(opcoes) : perguntarClaude(opcoes);
}

const GEMINI_URL = process.env.GEMINI_API_URL || 'https://generativelanguage.googleapis.com/v1beta';

async function perguntarGemini({ sistema, imagens = [], texto, schema, args = {} }) {
  const chave = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!chave) throw new Error('Defina GEMINI_API_KEY (chave do Google AI Studio) para usar --provedor gemini.');
  const modelo = nomeModelo(args);
  uso.modelo = modelo;

  const parts = [];
  imagens.forEach((im) => {
    if (im.rotulo) parts.push({ text: im.rotulo });
    parts.push({ inlineData: { mimeType: im.mime || 'image/jpeg', data: im.buf.toString('base64') } });
  });

  const chamar = async (comSchema) => {
    const corpo = {
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{
        role: 'user',
        parts: parts.concat([{
          text: comSchema ? texto
            : texto + '\n\nResponda SOMENTE com um objeto JSON válido (sem markdown) que siga exatamente este JSON Schema:\n' + JSON.stringify(schema)
        }])
      }],
      generationConfig: Object.assign({ responseMimeType: 'application/json', temperature: 0 }, comSchema ? { responseJsonSchema: schema } : {})
    };
    return fetch(`${GEMINI_URL}/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify(corpo)
    });
  };

  // 1ª tentativa com o schema "oficial"; se o modelo/versão não aceitar, repete com o schema no texto.
  let r = await chamar(true);
  if (r.status === 400) {
    const erro = await r.text();
    if (/schema/i.test(erro)) r = await chamar(false);
    else throw new Error('Gemini HTTP 400: ' + erro.slice(0, 300));
  }
  for (let tentativa = 0; (r.status === 429 || r.status >= 500) && tentativa < 3; tentativa++) {
    await new Promise((ok) => setTimeout(ok, 5000 * (tentativa + 1)));  // limite de uso / instabilidade: espera e tenta de novo
    r = await chamar(true);
  }
  if (!r.ok) {
    const erro = await r.text();
    const dica = r.status === 401 || r.status === 403 ? ' (chave GEMINI_API_KEY inválida ou sem permissão)' : r.status === 404 ? ' (modelo "' + modelo + '" não existe — ajuste --modelo ou GEMINI_MODELO)' : '';
    const e = new Error('Gemini HTTP ' + r.status + dica + ': ' + erro.slice(0, 300));
    e.fatal = r.status === 401 || r.status === 403 || r.status === 404;
    throw e;
  }

  const j = await r.json();
  uso.chamadas++;
  const um = j.usageMetadata || {};
  uso.entrada += um.promptTokenCount || 0;
  uso.saida += (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0);
  const cand = (j.candidates || [])[0];
  if (!cand || !cand.content || (cand.finishReason && !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(cand.finishReason))) return null;
  const txt = (cand.content.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim()
    .replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(txt); } catch { return null; }
}

export function resumoUso() {
  const p = PRECO[uso.modelo];
  const custo = p ? ' ≈ US$ ' + ((uso.entrada * p[0] + uso.saida * p[1]) / 1e6).toFixed(2) : '';
  return `${uso.chamadas} chamada(s) à IA · ${uso.entrada.toLocaleString('pt-BR')} tokens de entrada · ${uso.saida.toLocaleString('pt-BR')} de saída${custo}`;
}

/** Mensagem amigável para erros de credencial / rede. */
export function explicarErro(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'A IA recusou a credencial. Rode "ant auth login" ou defina ANTHROPIC_API_KEY (LEIA-ME.md, passo 2).';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Sua conta da API não tem acesso a este modelo. Tente --modelo claude-sonnet-5-5.';
  if (e instanceof Anthropic.RateLimitError) return 'Limite de uso da API atingido. Espere alguns minutos e rode de novo (o trabalho feito fica salvo).';
  if (e instanceof Anthropic.APIConnectionError) return 'Sem conexão com a API da Anthropic. Verifique a internet.';
  if (e instanceof Anthropic.APIError) return 'Erro da API (' + e.status + '): ' + e.message;
  return e && e.message ? e.message : String(e);
}
export const ehErroFatal = (e) => (e && e.fatal) || e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError;

/* ---------- descrição compacta de um Tipo para o prompt ---------- */
const corta = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

export function descreverTipo(t, periodo, opcoes = {}) {
  const tec = t.tecnico || {};
  const linhas = [
    `TIPO id="${t.id}" — ${t.titulo || t.denominacoes.join(', ')}`,
    `  período: ${periodo ? periodo.nome : t.periodoId} · emissão: ${t.periodo_emissao.texto || [t.periodo_emissao.inicio, t.periodo_emissao.fim].join('–')}`,
    `  país: ${t.origem.pais}${t.origem.estrangeira ? ' (estrangeira circulante no Brasil)' : ''} · autoridade: ${t.autoridade || '—'} · casas: ${(t.origem.casas_da_moeda || []).join(', ') || '—'}`,
    `  valores: ${t.denominacoes.join(', ')} · metal: ${tec.metal || '—'}`
  ];
  const esp = (tec.especificacoes_por_valor || []).filter((s) => s.diametro_mm || s.peso_g).map((s) => `${s.valor}${s.diametro_mm ? ' ' + s.diametro_mm + ' mm' : ''}${s.peso_g ? ' ' + s.peso_g + ' g' : ''}`);
  if (esp.length) linhas.push('  medidas: ' + esp.join('; '));
  if (t.anverso) linhas.push('  anverso: ' + corta(t.anverso, opcoes.curto ? 220 : 400));
  if (t.reverso) linhas.push('  reverso: ' + corta(t.reverso, opcoes.curto ? 220 : 400));
  if (t.origem.base_hospedeira) linhas.push('  moeda hospedeira: ' + corta(t.origem.base_hospedeira, 200));
  if (opcoes.comDatas !== false && t.datas.length) {
    linhas.push('  datas (use a chave exata): ' + t.datas.map((d) => `"${Schema().chaveData(d)}" = ${d.ano_texto}${d.letra_monetaria ? ' ' + d.letra_monetaria : ''}`).join(' | '));
  }
  if (opcoes.comVariantes !== false && t.variantes.length) {
    linhas.push('  variantes/erros:');
    t.variantes.forEach((v) => linhas.push(`    - id="${v.id}" [${v.tipo_anomalia}] ${corta(v.titulo, 120)}${v.dica_foto ? ' · foto mostra: ' + corta(v.dica_foto, 160) : ''}`));
  }
  return linhas.join('\n');
}

export function nomeArquivoSeguro(s) {
  return String(s).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 150);
}
