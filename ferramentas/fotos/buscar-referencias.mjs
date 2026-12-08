#!/usr/bin/env node
/* buscar-referencias.mjs — procura fotos de REFERÊNCIA (catálogo) para cada Tipo e deixa a IA conferir.
 *
 * Para cada Tipo sem foto:
 *   1. busca candidatas no Wikimedia Commons (livre, sem chave) e no Numista (se houver NUMISTA_API_KEY);
 *   2. manda as candidatas + a ficha do Tipo ao Claude, que escolhe a melhor foto de anverso e de reverso
 *      (ou nenhuma, se nada bater) e indica onde recortar quando a foto traz os dois lados;
 *   3. grava fotos-ia/referencias/<tipo>-<lado>.jpg e registra autor/licença no manifesto.
 *
 * Uso (na pasta do catálogo):
 *   node ferramentas/fotos/buscar-referencias.mjs --backup backup-catalogo.json [--periodo real] [--limite 5]
 * Opções: --saida pasta · --tipo id · --refazer · --so-licenca-livre · --aceitar-baixa · --modelo · --esforco low|medium|high
 */
import path from 'node:path';
import fs from 'node:fs';
import {
  lerArgs, carregarCatalogo, filtrarTipos, pastaSaida, abrirManifesto, abrirImagem, paraClaude, recortarESalvar,
  baixar, USER_AGENT, perguntarJSON, resumoUso, descreverTipo, semAcento, explicarErro, ehErroFatal, nomeArquivoSeguro, nomeModelo
} from './lib.mjs';

const args = lerArgs();
const MAX_CANDIDATAS = Number(args.candidatas || 8);
const WIKI = process.env.WIKIMEDIA_API || 'https://commons.wikimedia.org/w/api.php';
const NUMISTA = process.env.NUMISTA_API || 'https://api.numista.com/v3';
const NUMISTA_KEY = process.env.NUMISTA_API_KEY || args['numista-key'] || null;

/* ---------- montagem das buscas ---------- */
const PAISES_EN = [
  [/brasil|brazil/, 'Brazil'], [/portug/, 'Portugal'], [/espanh|castel|peru|potos|mexic|hispano/, 'Spain colonial'],
  [/holand|wic|neerland|paises baixos/, 'Dutch Brazil'], [/franc/, 'France'], [/inglat|gra-bretanha|reino unido da gra/, 'Great Britain'],
  [/estados unidos/, 'United States'], [/argentin/, 'Argentina'], [/bolivia/, 'Bolivia'], [/uruguai/, 'Uruguay']
];
function paisEN(t) {
  const p = semAcento(t.origem.pais);
  const achado = PAISES_EN.find(([re]) => re.test(p));
  return achado ? achado[1] : t.origem.pais;
}
function denominacaoLimpa(t) {
  return String(t.denominacoes[0] || '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
}
function anoRepresentativo(t) {
  const d = t.datas.find((x) => Number.isInteger(x.ano));
  return d ? d.ano : (t.periodo_emissao.inicio || '');
}
function consultas(t) {
  const den = denominacaoLimpa(t), pais = paisEN(t), ano = anoRepresentativo(t);
  return [...new Set([`${den} ${ano} ${pais} coin`, `${den} ${pais} coin`, `${pais} ${den} ${ano}`].map((s) => s.replace(/\s+/g, ' ').trim()))];
}
const tirarHTML = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/* ---------- Wikimedia Commons ---------- */
async function buscarWikimedia(q) {
  const u = new URL(WIKI);
  Object.entries({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6', gsrlimit: '6',
    gsrsearch: q + ' filetype:bitmap', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1200'
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { headers: { 'User-Agent': USER_AGENT } });
  if (!r.ok) throw new Error('Wikimedia HTTP ' + r.status);
  const j = await r.json();
  return ((j.query && j.query.pages) || []).map((p) => {
    const ii = (p.imageinfo || [])[0];
    if (!ii || !ii.thumburl) return null;
    const em = ii.extmetadata || {};
    const lic = em.LicenseShortName ? tirarHTML(em.LicenseShortName.value) : null;
    return {
      fonte: 'Wikimedia Commons', url: ii.thumburl, url_origem: ii.descriptionurl || null,
      autor: em.Artist ? tirarHTML(em.Artist.value) : null, licenca: lic,
      livre: !!lic && /cc|public domain|domínio público|pd|gfdl/i.test(lic),
      titulo: p.title, dica_lado: null
    };
  }).filter(Boolean);
}

/* ---------- Numista (opcional, precisa de chave gratuita) ---------- */
async function numista(caminho, params) {
  const u = new URL(NUMISTA + caminho);
  Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== '') u.searchParams.set(k, v); });
  const r = await fetch(u, { headers: { 'Numista-API-Key': NUMISTA_KEY, 'User-Agent': USER_AGENT } });
  if (!r.ok) throw new Error('Numista HTTP ' + r.status);
  return r.json();
}
async function buscarNumista(t) {
  if (!NUMISTA_KEY) return [];
  const den = denominacaoLimpa(t), ano = anoRepresentativo(t);
  const issuer = /brasil|brazil/.test(semAcento(t.origem.pais)) ? 'bresil' : undefined;
  let res = await numista('/types', { q: den, issuer, year: ano || undefined, lang: 'pt', count: 10 });
  if (!res.types || !res.types.length) res = await numista('/types', { q: den + ' ' + (issuer ? '' : paisEN(t)), lang: 'pt', count: 10 });
  const tipos = (res.types || []).slice(0, 3);
  const out = [];
  for (const nt of tipos) {
    const det = await numista('/types/' + nt.id, { lang: 'pt' });
    for (const [lado, chave] of [['anverso', 'obverse'], ['reverso', 'reverse']]) {
      const f = det[chave];
      if (!f || !f.picture) continue;
      out.push({
        fonte: 'Numista', url: f.picture, url_origem: 'https://pt.numista.com/catalogue/pieces' + nt.id + '.html',
        autor: f.picture_copyright || null, licenca: f.picture_license_name || (f.picture_copyright ? '© ' + f.picture_copyright : null),
        livre: !!f.picture_license_name && /cc|public/i.test(f.picture_license_name),
        titulo: (det.title || nt.title) + (det.min_year ? ` (${det.min_year}–${det.max_year})` : ''), dica_lado: lado
      });
    }
  }
  return out;
}

/* ---------- conferência pela IA ---------- */
const SISTEMA = `Você é numismata especialista em moedas que circularam no Brasil (colônia, império, república, cruzeiro, real) e nas estrangeiras que circularam aqui.
Sua tarefa é conferir se fotos de catálogo correspondem EXATAMENTE a um Tipo de moeda descrito: mesmo desenho, mesma liga e mesmo módulo.
Leia legendas, datas, valores e o desenho. Um Tipo diferente da mesma denominação (outra família, outra liga, outra efígie, comemorativa x comum) NÃO serve.
Seja rigoroso: na dúvida, escolha null ou confiança "baixa". Nunca invente.
REGRA FIXA: se o valor facial, a data, a efígie ou o desenho da imagem divergirem da ficha, "candidato" deve ser null — mesmo que seja a única imagem parecida. Nunca escolha uma moeda de outro valor ou de outra série.`;

const SEL = {
  type: 'object', additionalProperties: false, required: ['candidato', 'caixa', 'confianca', 'motivo'],
  properties: {
    candidato: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
    caixa: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['x0', 'y0', 'x1', 'y1'], properties: { x0: { type: 'integer' }, y0: { type: 'integer' }, x1: { type: 'integer' }, y1: { type: 'integer' } } }] },
    confianca: { enum: ['alta', 'media', 'baixa'] },
    motivo: { type: 'string' }
  }
};
const SCHEMA_ESCOLHA = { type: 'object', additionalProperties: false, required: ['anverso', 'reverso'], properties: { anverso: SEL, reverso: SEL } };

async function conferir(t, periodo, cands) {
  const imagens = cands.map((c, i) => ({
    rotulo: `Candidato ${i} — ${c.fonte}: ${c.titulo}${c.dica_lado ? ' (a fonte diz: ' + c.dica_lado + ')' : ''} — imagem ${c.enviada.w}x${c.enviada.h} px`,
    buf: c.enviada.buf, mime: c.enviada.mime
  }));
  const texto = `Ficha do Tipo a ilustrar:\n${descreverTipo(t, periodo, { comVariantes: false })}

Escolha, entre os candidatos acima, a melhor foto do ANVERSO e a melhor do REVERSO deste Tipo.
- "candidato": número do candidato, ou null se nenhum corresponder com segurança a este Tipo.
- Se a imagem escolhida mostrar os DOIS lados lado a lado (ou várias moedas), dê em "caixa" o retângulo, em pixels da própria imagem do candidato (origem no canto superior esquerdo), que contém só o lado pedido. Se a imagem já mostra só aquele lado, use null.
- Prefira fotos nítidas, de frente, de uma única peça, sem marca-d'água pesada.
- "motivo": uma frase dizendo o que confirma (legenda, data, efígie, valor) ou o que diverge.
- Confiança "alta" só quando você leu na imagem o valor e a legenda e eles batem com a ficha.`;
  return perguntarJSON({ sistema: SISTEMA, imagens, texto, schema: SCHEMA_ESCOLHA, args });
}

/* ---------- principal ---------- */
async function main() {
  const cat = carregarCatalogo(args);
  const pasta = pastaSaida(args);
  const man = abrirManifesto(pasta);
  const perPorId = new Map(cat.periodos.map((p) => [p.id, p]));
  let tipos = filtrarTipos(cat, args);

  // pula Tipos que já têm foto no app ou já foram processados (a não ser com --refazer)
  tipos = tipos.filter((t) => {
    if (args.refazer) return true;
    if (man.processados.referencias[t.id]) return false;
    return !(cat.imagensExistentes.has(t.id + '|anverso') && cat.imagensExistentes.has(t.id + '|reverso'));
  });
  if (args.limite) tipos = tipos.slice(0, Number(args.limite));
  console.log(`${tipos.length} Tipo(s) para buscar. Fontes: Wikimedia Commons${NUMISTA_KEY ? ' + Numista' : ' (Numista desligado: defina NUMISTA_API_KEY para usar)'}.`);
  if (!tipos.length) return;

  let ok = 0;
  for (const [n, t] of tipos.entries()) {
    const periodo = perPorId.get(t.periodoId);
    process.stdout.write(`[${n + 1}/${tipos.length}] ${t.titulo || t.id}\n`);
    try {
      // 1. candidatas
      let cands = [];
      try { cands.push(...await buscarNumista(t)); } catch (e) { console.log('   Numista: ' + e.message); }
      for (const q of consultas(t)) {
        if (cands.length >= MAX_CANDIDATAS * 2) break;
        try { cands.push(...await buscarWikimedia(q)); } catch (e) { console.log('   Wikimedia: ' + e.message); break; }
      }
      const vistos = new Set();
      cands = cands.filter((c) => !vistos.has(c.url) && vistos.add(c.url));
      if (args['so-licenca-livre']) cands = cands.filter((c) => c.livre);
      cands = cands.slice(0, MAX_CANDIDATAS);
      if (!cands.length) { console.log('   nenhuma candidata encontrada'); man.processados.referencias[t.id] = { em: new Date().toISOString(), resultado: 'sem-candidatas' }; man.salvar(); continue; }

      // 2. baixa e reduz
      const prontas = [];
      let ultimoErro = '';
      for (const c of cands) {
        try {
          c.img = await abrirImagem(await baixar(c.url));
          c.enviada = await paraClaude(c.img, 700);
          prontas.push(c);
        } catch (e) { ultimoErro = e.message; /* imagem quebrada: ignora */ }
        await new Promise((ok) => setTimeout(ok, 300)); // um respiro entre downloads (evita bloqueio do site)
      }
      if (!prontas.length) { console.log('   não consegui baixar as candidatas (' + ultimoErro.slice(0, 120) + ') — rode de novo mais tarde'); continue; }

      // 3. IA escolhe
      const escolha = await conferir(t, periodo, prontas);
      if (!escolha) { console.log('   a IA não respondeu (recusa ou resposta vazia)'); continue; }
      const resultado = {};
      for (const lado of ['anverso', 'reverso']) {
        const s = escolha[lado];
        resultado[lado] = s;
        if (!s || s.candidato === null || !prontas[s.candidato]) { console.log(`   ${lado}: nenhuma serve — ${s ? s.motivo : ''}`); continue; }
        const c = prontas[s.candidato];
        const revisar = s.confianca === 'baixa' && !args['aceitar-baixa'];
        const arquivo = path.join(revisar ? 'revisar' : 'referencias', nomeArquivoSeguro(t.id + '-' + lado) + '.jpg');
        await recortarESalvar(c.img, c.enviada, s.caixa, path.join(pasta, arquivo), 1200);
        man.itens = man.itens.filter((i) => !(i.alvo === t.id && i.lado === lado && i.origem === 'referencia'));
        man.itens.push({
          alvo: t.id, tipoId: t.id, lado, origem: 'referencia', arquivo: arquivo.split(path.sep).join('/'),
          status: revisar ? 'revisar' : 'aprovada',
          fonte: c.fonte, autor: c.autor, licenca: c.licenca, url_origem: c.url_origem, livre: c.livre,
          verificacao: { por: 'IA (' + nomeModelo(args) + ')', confianca: s.confianca, motivo: s.motivo, em: new Date().toISOString().slice(0, 10) }
        });
        console.log(`   ${lado}: ${c.fonte} · confiança ${s.confianca}${revisar ? ' → pasta revisar/' : ''} — ${s.motivo}`);
        ok++;
      }
      man.processados.referencias[t.id] = { em: new Date().toISOString(), resultado };
      man.salvar();
    } catch (e) {
      console.log('   erro: ' + explicarErro(e));
      if (ehErroFatal(e)) break;
    }
  }
  console.log(`\nPronto: ${ok} foto(s) de referência gravadas em ${pasta}.\n${resumoUso()}`);
  console.log('Próximo passo: node ferramentas/fotos/montar-saida.mjs --backup <seu-backup.json>');
}

main().catch((e) => { console.error('Falhou: ' + explicarErro(e)); process.exit(1); });
