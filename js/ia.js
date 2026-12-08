/* ia.js — "Fotos com IA" dentro do app (sem Prompt de Comando).
 *
 * Aba "Fotos de catálogo": para cada Tipo sem foto, busca candidatas no Wikimedia Commons
 *   (e no Numista, se houver chave), a IA escolhe o anverso e o reverso certos e a foto
 *   é gravada direto no catálogo, com autor e licença.
 * Aba "Minhas moedas": você arrasta as fotos das suas moedas; a IA identifica Tipo, ano e
 *   variante, recorta e grava na data certa, marcando "possuo".
 *
 * Vários Tipos/fotos são processados ao mesmo tempo (padrão: 4) para ir mais rápido.
 * Provedores: Gemini (Google) ou Claude (Anthropic). A chave fica só neste computador (localStorage).
 * Regras de proteção: uma foto que você pôs à mão nunca é trocada; foto da sua peça nunca é trocada por referência.
 */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const CONF_KEY = 'iaConfig';
  const PADRAO = { provedor: 'gemini', chaveGemini: '', chaveClaude: '', modeloGemini: 'gemini-3.5-flash-lite', modeloClaude: 'claude-opus-5-5', chaveNumista: '', paralelo: 4, soLivre: false };
  let parar = false;
  let rodando = false;
  const revisar = [];  // fotos com dúvida: { alvo, lado, blob, credito, titulo, motivo, tipoId, sel }
  const gravadas = []; // fotos já gravadas nesta sessão: { ids, blob, titulo, motivo, credito, possuoAlvo, mantida, sel }

  /* ---------- utilidades ---------- */
  function conf() { return Object.assign({}, PADRAO, JSON.parse(localStorage.getItem(CONF_KEY) || '{}')); }
  function salvarConf(c) { localStorage.setItem(CONF_KEY, JSON.stringify(c)); }
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const corta = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const tirarHTML = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  async function buscarComEspera(url, opcoes, tentativas = 3) {
    for (let i = 0; ; i++) {
      const r = await fetch(url, opcoes);
      if ((r.status === 429 || r.status >= 500) && i < tentativas) { await dormir((Number(r.headers.get('retry-after')) || 4 * (i + 1)) * 1000); continue; }
      return r;
    }
  }

  /** Executa tarefas com N de cada vez. */
  async function emParalelo(itens, n, fn) {
    let i = 0;
    const trabalhador = async () => { while (!parar && i < itens.length) { const k = i++; await fn(itens[k], k); } };
    await Promise.all(Array.from({ length: Math.max(1, n) }, trabalhador));
  }

  /* ---------- imagens (canvas) ---------- */
  async function abrirImagem(blob) {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return { bmp, w: bmp.width, h: bmp.height };
  }
  function canvasDe(img, sx, sy, sw, sh, ladoMax) {
    const esc = Math.min(1, ladoMax / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * esc)); c.height = Math.max(1, Math.round(sh * esc));
    c.getContext('2d').drawImage(img.bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }
  const canvasParaBlob = (c, q = 0.88) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
  async function canvasParaB64(c) { const b = await canvasParaBlob(c, 0.85); return (await Imagens.blobParaDataURL(b)).split(',')[1]; }

  /** Versão reduzida para a IA; as coordenadas da resposta voltam nesta escala. */
  async function paraIA(img, ladoMax) {
    const c = canvasDe(img, 0, 0, img.w, img.h, ladoMax);
    return { b64: await canvasParaB64(c), w: c.width, h: c.height, escala: c.width / img.w };
  }
  /** Recorta pela caixa (pixels da imagem enviada à IA), com margem; devolve Blob JPEG. */
  async function recortar(img, enviada, caixa, ladoMax) {
    let x0 = 0, y0 = 0, x1 = img.w, y1 = img.h;
    if (caixa && caixa.x1 > caixa.x0 && caixa.y1 > caixa.y0) {
      const f = 1 / enviada.escala;
      let a = caixa.x0 * f, b = caixa.y0 * f, c = caixa.x1 * f, d = caixa.y1 * f;
      const m = 0.04 * Math.max(c - a, d - b);
      a = Math.max(0, a - m); b = Math.max(0, b - m); c = Math.min(img.w, c + m); d = Math.min(img.h, d + m);
      if (c - a > 20 && d - b > 20 && (c - a) * (d - b) > 0.02 * img.w * img.h) { x0 = a; y0 = b; x1 = c; y1 = d; }
    }
    return canvasParaBlob(canvasDe(img, x0, y0, x1 - x0, y1 - y0, ladoMax));
  }

  /* ---------- IA: Gemini ou Claude ---------- */
  const uso = { chamadas: 0, entrada: 0, saida: 0 };

  async function perguntarJSON({ sistema, imagens, texto, schema }) {
    const c = conf();
    return c.provedor === 'claude' ? perguntarClaude(c, sistema, imagens, texto, schema) : perguntarGemini(c, sistema, imagens, texto, schema);
  }

  async function perguntarGemini(c, sistema, imagens, texto, schema) {
    if (!c.chaveGemini) throw erroFatal('Informe a chave do Gemini na aba Configuração.');
    const parts = [];
    imagens.forEach((im) => { if (im.rotulo) parts.push({ text: im.rotulo }); parts.push({ inlineData: { mimeType: 'image/jpeg', data: im.b64 } }); });
    const chamar = (comSchema) => buscarComEspera(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.modeloGemini)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.chaveGemini },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: parts.concat([{ text: comSchema ? texto : texto + '\n\nResponda SOMENTE com um objeto JSON válido (sem markdown) que siga este JSON Schema:\n' + JSON.stringify(schema) }]) }],
        generationConfig: Object.assign({ responseMimeType: 'application/json', temperature: 0 }, comSchema ? { responseJsonSchema: schema } : {})
      })
    });
    let r = await chamar(true);
    if (r.status === 400) { const t = await r.text(); if (/schema/i.test(t)) r = await chamar(false); else throw new Error('Gemini 400: ' + t.slice(0, 200)); }
    if (!r.ok) {
      const t = await r.text();
      if (r.status === 404) throw erroFatal('O modelo "' + c.modeloGemini + '" não existe mais. Troque o modelo na Configuração. Resposta do Google: ' + t.slice(0, 250));
      if (r.status === 401 || r.status === 403) throw erroFatal('Chave do Gemini recusada (' + r.status + '). Confira a chave na Configuração.');
      throw new Error('Gemini ' + r.status + ': ' + t.slice(0, 200));
    }
    const j = await r.json();
    const um = j.usageMetadata || {};
    uso.chamadas++; uso.entrada += um.promptTokenCount || 0; uso.saida += (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0);
    const cand = (j.candidates || [])[0];
    if (!cand || !cand.content || (cand.finishReason && !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(cand.finishReason))) return null;
    const txt = (cand.content.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(txt); } catch (e) { return null; }
  }

  async function perguntarClaude(c, sistema, imagens, texto, schema) {
    if (!c.chaveClaude) throw erroFatal('Informe a chave do Claude na aba Configuração.');
    const content = [];
    imagens.forEach((im) => { if (im.rotulo) content.push({ type: 'text', text: im.rotulo }); content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: im.b64 } }); });
    content.push({ type: 'text', text: texto });
    const corpo = { model: c.modeloClaude, max_tokens: 16000, system: sistema, output_config: { effort: 'medium', format: { type: 'json_schema', schema } }, messages: [{ role: 'user', content }] };
    const cabecalhos = { 'content-type': 'application/json', 'x-api-key': c.chaveClaude, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    if (/^claude-(opus-5|fable|sonnet-5-5)/.test(c.modeloClaude)) { cabecalhos['anthropic-beta'] = 'server-side-fallback-2026-07-01'; corpo.fallbacks = 'default'; }
    const r = await buscarComEspera('https://api.anthropic.com/v1/messages', { method: 'POST', headers: cabecalhos, body: JSON.stringify(corpo) });
    if (!r.ok) {
      const t = await r.text();
      if (r.status === 401 || r.status === 403 || r.status === 404) throw erroFatal('Claude ' + r.status + ': ' + t.slice(0, 250));
      throw new Error('Claude ' + r.status + ': ' + t.slice(0, 200));
    }
    const j = await r.json();
    uso.chamadas++; uso.entrada += (j.usage && j.usage.input_tokens) || 0; uso.saida += (j.usage && j.usage.output_tokens) || 0;
    if (j.stop_reason === 'refusal' || j.stop_reason === 'max_tokens') return null;
    const b = (j.content || []).find((x) => x.type === 'text');
    try { return b ? JSON.parse(b.text) : null; } catch (e) { return null; }
  }
  function erroFatal(msg) { const e = new Error(msg); e.fatal = true; return e; }

  /* ---------- descrição de um Tipo para o prompt ---------- */
  function descreverTipo(t, opcoes = {}) {
    const tec = t.tecnico || {};
    const per = App.estado.periodos.find((p) => p.id === t.periodoId);
    const L = [
      `TIPO id="${t.id}" — ${t.titulo || t.denominacoes.join(', ')}`,
      `  período: ${per ? per.nome : t.periodoId} · emissão: ${t.periodo_emissao.texto || [t.periodo_emissao.inicio, t.periodo_emissao.fim].join('–')}`,
      `  país: ${t.origem.pais}${t.origem.estrangeira ? ' (estrangeira circulante no Brasil)' : ''} · autoridade: ${t.autoridade || '—'}`,
      `  valores: ${t.denominacoes.join(', ')} · metal: ${tec.metal || '—'}`
    ];
    const esp = (tec.especificacoes_por_valor || []).filter((s) => s.diametro_mm || s.peso_g).map((s) => `${s.valor}${s.diametro_mm ? ' ' + s.diametro_mm + ' mm' : ''}${s.peso_g ? ' ' + s.peso_g + ' g' : ''}`);
    if (esp.length) L.push('  medidas: ' + esp.join('; '));
    if (t.anverso) L.push('  anverso: ' + corta(t.anverso, opcoes.curto ? 220 : 400));
    if (t.reverso) L.push('  reverso: ' + corta(t.reverso, opcoes.curto ? 220 : 400));
    if (opcoes.comDatas && t.datas.length) L.push('  datas (use a chave exata): ' + t.datas.map((d) => `"${Schema.chaveData(d)}" = ${d.ano_texto}${d.letra_monetaria ? ' ' + d.letra_monetaria : ''}`).join(' | '));
    if (opcoes.comVariantes && t.variantes.length) {
      L.push('  variantes/erros:');
      t.variantes.forEach((v) => L.push(`    - id="${v.id}" [${v.tipo_anomalia}] ${corta(v.titulo, 120)}${v.dica_foto ? ' · foto mostra: ' + corta(v.dica_foto, 160) : ''}`));
    }
    return L.join('\n');
  }

  /* ---------- gravação (mesmas regras de proteção da importação) ---------- */
  async function gravar(alvo, lado, blob, credito) {
    const dataUrl = await Imagens.blobParaDataURL(blob);
    const imagem = Object.assign({ lado, dataUrl }, credito);
    return Dados.gravarFotosImportadas([{ alvo, imagem }]);
  }
  let pendenteRecarga = 0;
  async function talvezRecarregar(forcar) {
    pendenteRecarga++;
    if (forcar || pendenteRecarga >= 6) { pendenteRecarga = 0; await App.recarregar(); }
  }

  /* ====================== FOTOS DE CATÁLOGO ====================== */
  const SISTEMA_REF = `Você é numismata especialista em moedas que circularam no Brasil (colônia, império, república, cruzeiro, real) e nas estrangeiras que circularam aqui.
Sua tarefa é conferir se fotos de catálogo correspondem EXATAMENTE a um Tipo de moeda descrito: mesmo desenho, mesma liga e mesmo módulo.
Leia legendas, datas, valores e o desenho. Um Tipo diferente da mesma denominação (outra família, outra liga, outra efígie, comemorativa x comum) NÃO serve.
REGRA FIXA: se o valor facial, a data, a efígie ou o desenho divergirem da ficha, "candidato" deve ser null — mesmo que seja a única imagem parecida. Na dúvida, null ou confiança "baixa". Nunca invente.`;
  const CAIXA = { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['x0', 'y0', 'x1', 'y1'], properties: { x0: { type: 'integer' }, y0: { type: 'integer' }, x1: { type: 'integer' }, y1: { type: 'integer' } } }] };
  const SEL = { type: 'object', additionalProperties: false, required: ['candidato', 'caixa', 'confianca', 'motivo'], properties: { candidato: { anyOf: [{ type: 'integer' }, { type: 'null' }] }, caixa: CAIXA, confianca: { enum: ['alta', 'media', 'baixa'] }, motivo: { type: 'string' } } };
  const SCHEMA_REF = { type: 'object', additionalProperties: false, required: ['anverso', 'reverso'], properties: { anverso: SEL, reverso: SEL } };

  const PAISES_EN = [[/brasil|brazil/, 'Brazil'], [/portug/, 'Portugal'], [/espanh|castel|peru|potos|mexic|hispano/, 'Spain colonial'], [/holand|wic|neerland/, 'Dutch Brazil'], [/franc/, 'France'], [/inglat|gra-bretanha/, 'Great Britain'], [/estados unidos/, 'United States'], [/argentin/, 'Argentina'], [/bolivia/, 'Bolivia'], [/uruguai/, 'Uruguay']];
  const paisEN = (t) => { const p = semAcento(t.origem.pais); const a = PAISES_EN.find(([re]) => re.test(p)); return a ? a[1] : t.origem.pais; };
  const denLimpa = (t) => String(t.denominacoes[0] || '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
  const anoRep = (t) => { const d = t.datas.find((x) => Number.isInteger(x.ano)); return d ? d.ano : (t.periodo_emissao.inicio || ''); };

  async function buscarWikimedia(q) {
    const u = new URL('https://commons.wikimedia.org/w/api.php');
    Object.entries({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'search', gsrnamespace: '6', gsrlimit: '6', gsrsearch: q + ' filetype:bitmap', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '1000' })
      .forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await buscarComEspera(u);
    if (!r.ok) throw new Error('Wikimedia ' + r.status);
    const j = await r.json();
    return ((j.query && j.query.pages) || []).map((p) => {
      const ii = (p.imageinfo || [])[0]; if (!ii || !ii.thumburl) return null;
      const em = ii.extmetadata || {}; const lic = em.LicenseShortName ? tirarHTML(em.LicenseShortName.value) : null;
      return { fonte: 'Wikimedia Commons', url: ii.thumburl, url_origem: ii.descriptionurl || null, autor: em.Artist ? tirarHTML(em.Artist.value) : null, licenca: lic, livre: !!lic && /cc|public domain|pd|gfdl/i.test(lic), titulo: p.title, dica: null };
    }).filter(Boolean);
  }
  let numistaOk = true;
  async function buscarNumista(t, chave) {
    if (!chave || !numistaOk) return [];
    const h = { headers: { 'Numista-API-Key': chave } };
    try {
      const issuer = /brasil|brazil/.test(semAcento(t.origem.pais)) ? '&issuer=bresil' : '';
      const ano = anoRep(t);
      let r = await buscarComEspera(`https://api.numista.com/v3/types?lang=pt&count=6&q=${encodeURIComponent(denLimpa(t))}${issuer}${ano ? '&year=' + ano : ''}`, h);
      let j = r.ok ? await r.json() : { types: [] };
      if (!j.types || !j.types.length) { r = await buscarComEspera(`https://api.numista.com/v3/types?lang=pt&count=6&q=${encodeURIComponent(denLimpa(t))}${issuer}`, h); j = r.ok ? await r.json() : { types: [] }; }
      const out = [];
      for (const nt of (j.types || []).slice(0, 3)) {
        const rd = await buscarComEspera(`https://api.numista.com/v3/types/${nt.id}?lang=pt`, h);
        if (!rd.ok) continue;
        const det = await rd.json();
        [['anverso', 'obverse'], ['reverso', 'reverse']].forEach(([lado, k]) => {
          const f = det[k]; if (!f || !f.picture) return;
          out.push({ fonte: 'Numista', url: f.picture, url_origem: 'https://pt.numista.com/catalogue/pieces' + nt.id + '.html', autor: f.picture_copyright || null, licenca: f.picture_license_name || (f.picture_copyright ? '© ' + f.picture_copyright : null), livre: !!f.picture_license_name && /cc|public/i.test(f.picture_license_name), titulo: (det.title || nt.title) + (det.min_year ? ` (${det.min_year}–${det.max_year})` : ''), dica: lado });
        });
      }
      return out;
    } catch (e) {
      numistaOk = false; // bloqueado no navegador (CORS) ou fora do ar: segue só com Wikimedia
      log('Numista indisponível neste navegador; seguindo só com Wikimedia.', 'aviso');
      return [];
    }
  }

  async function processarTipo(t, c) {
    let cands = await buscarNumista(t, c.chaveNumista);
    const den = denLimpa(t), pais = paisEN(t), ano = anoRep(t);
    for (const q of [...new Set([`${den} ${ano} ${pais} coin`, `${den} ${pais} coin`])]) {
      if (cands.length >= 12) break;
      try { cands.push(...await buscarWikimedia(q)); } catch (e) { break; }
    }
    const vistos = new Set();
    cands = cands.filter((x) => !vistos.has(x.url) && vistos.add(x.url));
    if (c.soLivre) cands = cands.filter((x) => x.livre);
    cands = cands.slice(0, 8);
    if (!cands.length) return { msg: 'nenhuma foto encontrada nas fontes' };

    const prontas = [];
    await Promise.all(cands.map(async (x) => {
      try {
        const r = await buscarComEspera(x.url);
        if (!r.ok) return;
        x.img = await abrirImagem(await r.blob());
        x.env = await paraIA(x.img, 700);
        prontas.push(x);
      } catch (e) { /* imagem que não abre: ignora */ }
    }));
    if (!prontas.length) return { msg: 'não consegui baixar as fotos encontradas' };

    const imagens = prontas.map((x, i) => ({ rotulo: `Candidato ${i} — ${x.fonte}: ${x.titulo}${x.dica ? ' (a fonte diz: ' + x.dica + ')' : ''} — ${x.env.w}x${x.env.h} px`, b64: x.env.b64 }));
    const texto = `Ficha do Tipo a ilustrar:\n${descreverTipo(t)}

Escolha a melhor foto do ANVERSO e a melhor do REVERSO deste Tipo entre os candidatos.
- "candidato": número do candidato, ou null se nenhum corresponder com segurança.
- Se a imagem escolhida mostrar os DOIS lados (ou várias moedas), dê em "caixa" o retângulo, em pixels da imagem do candidato, só do lado pedido; se já mostra só aquele lado, null.
- Confiança "alta" só quando você leu o valor e a legenda e eles batem com a ficha.
- "motivo": uma frase com o que confirma ou o que diverge.`;
    const esc = await perguntarJSON({ sistema: SISTEMA_REF, imagens, texto, schema: SCHEMA_REF });
    if (!esc) return { msg: 'a IA não respondeu' };

    const partes = [];
    for (const lado of ['anverso', 'reverso']) {
      const s = esc[lado];
      if (!s || s.candidato === null || !prontas[s.candidato]) { partes.push(`${lado}: nenhuma serve`); continue; }
      const x = prontas[s.candidato];
      const blob = await recortar(x.img, x.env, s.caixa, 1200);
      const credito = { origem: 'referencia', fonte: x.fonte, autor: x.autor, licenca: x.licenca, url_origem: x.url_origem, verificacao: { por: 'IA (' + modeloAtual() + ')', confianca: s.confianca, motivo: s.motivo, em: new Date().toISOString().slice(0, 10) } };
      if (s.confianca === 'baixa') { adicionarRevisar({ alvo: t.id, lado, blob, credito, titulo: (t.titulo || t.id) + ' — ' + lado, motivo: s.motivo }); partes.push(`${lado}: dúvida (ver "Para conferir")`); continue; }
      const rel = await gravar(t.id, lado, blob, credito);
      partes.push(rel.fotosPreservadas ? `${lado}: mantida a sua foto` : `${lado}: ✓ ${x.fonte} (${s.confianca})`);
      if (!rel.fotosPreservadas) registrarGravada({ ids: [t.id + '|' + lado], blob, titulo: (t.titulo || t.id) + ' — ' + lado, motivo: s.motivo, credito });
    }
    await talvezRecarregar();
    return { msg: partes.join(' · ') };
  }

  async function iniciarReferencias() {
    const c = lerConfDoFormulario();
    const escopo = $('#ia-escopo').value;
    let tipos = App.estado.tipos.slice();
    if (escopo === 'periodo' && App.estado.periodoAtual && App.estado.periodoAtual !== '*') tipos = tipos.filter((t) => t.periodoId === App.estado.periodoAtual);
    const comFoto = new Set((await DB.todos('imagens')).map((r) => r.id));
    if (!$('#ia-refazer').checked) tipos = tipos.filter((t) => !(comFoto.has(t.id + '|anverso') && comFoto.has(t.id + '|reverso')));
    const lim = Number($('#ia-limite').value) || 0;
    if (lim) tipos = tipos.slice(0, lim);
    if (!tipos.length) return log('Todos os Tipos deste escopo já têm foto de anverso e reverso.', 'ok');
    await executar(tipos, c, async (t) => {
      try { const r = await processarTipo(t, c); log(`${t.titulo || t.id}: ${r.msg}`); }
      catch (e) { log(`${t.titulo || t.id}: erro — ${e.message}`, 'erro'); if (e.fatal) parar = true; }
    });
  }

  /* ====================== MINHAS MOEDAS ====================== */
  const SISTEMA_MINHAS = `Você é numismata especialista em moedas que circularam no Brasil (colônia, império, república, cruzeiro, real) e nas estrangeiras que circularam aqui.
Você identifica fotos de moedas de um colecionador. Leia com atenção legendas, data, valor, marca de casa da moeda, efígie e desenho.
Para erros e variantes, só aponte o que estiver realmente visível. Na dúvida, "baixa". Nunca invente ids.`;
  const TXT_NULO = { anyOf: [{ type: 'string' }, { type: 'null' }] };
  const CAIXA_OBR = { type: 'object', additionalProperties: false, required: ['x0', 'y0', 'x1', 'y1'], properties: { x0: { type: 'integer' }, y0: { type: 'integer' }, x1: { type: 'integer' }, y1: { type: 'integer' } } };
  const SCHEMA_DESC = { type: 'object', additionalProperties: false, required: ['moedas', 'observacao'], properties: {
    moedas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['lado', 'caixa', 'pais', 'denominacao', 'ano_gravado', 'ano_numero', 'metal_aparente', 'legendas', 'desenho', 'anomalias_visiveis'], properties: {
      lado: { enum: ['anverso', 'reverso', 'borda', 'indeterminado'] }, caixa: CAIXA_OBR, pais: { type: 'string' }, denominacao: { type: 'string' }, ano_gravado: TXT_NULO,
      ano_numero: { anyOf: [{ type: 'integer' }, { type: 'null' }] }, metal_aparente: { type: 'string' }, legendas: { type: 'array', items: { type: 'string' } }, desenho: { type: 'string' }, anomalias_visiveis: { type: 'string' } } } },
    observacao: { type: 'string' } } };
  const SCHEMA_ESC = { type: 'object', additionalProperties: false, required: ['tipo_id', 'data_chave', 'variante_id', 'lado', 'confianca', 'motivo'], properties: {
    tipo_id: TXT_NULO, data_chave: TXT_NULO, variante_id: TXT_NULO, lado: { enum: ['anverso', 'reverso', 'detalhe', 'borda'] }, confianca: { enum: ['alta', 'media', 'baixa'] }, motivo: { type: 'string' } } };

  const palavras = (s) => semAcento(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 || /^\d+$/.test(w));
  function pontuar(t, m) {
    let p = 0; const pe = t.periodo_emissao;
    if (Number.isInteger(m.ano_numero)) {
      if (t.datas.some((d) => d.ano === m.ano_numero)) p += 4;
      else if (Number.isInteger(pe.inicio) && m.ano_numero >= pe.inicio && m.ano_numero <= (pe.fim || 9999)) p += 2.5;
      else if (t.datas.some((d) => String(d.ano_texto).includes(String(m.ano_numero)))) p += 2;
      else if (Number.isInteger(pe.inicio)) p -= 3;
    }
    const denT = new Set(palavras(t.denominacoes.join(' ') + ' ' + (t.titulo || '')));
    palavras(m.denominacao).forEach((w) => { if (denT.has(w)) p += /^\d+$/.test(w) ? 2 : 1.5; });
    const pf = semAcento(m.pais);
    if (/brasil|brazil/.test(pf) && !t.origem.estrangeira) p += 1; else if (palavras(t.origem.pais).some((w) => pf.includes(w))) p += 1;
    const met = palavras(m.metal_aparente)[0]; if (met && semAcento(t.tecnico.metal).includes(met)) p += 0.5;
    const tx = new Set(palavras([t.anverso, t.reverso, t.titulo, t.autoridade].join(' '))); let b = 0;
    (m.legendas || []).forEach((l) => palavras(l).forEach((w) => { if (w.length >= 4 && tx.has(w)) b += 0.4; }));
    return p + Math.min(3, b);
  }

  async function processarFoto(arq, site) {
    const img = await abrirImagem(arq);
    const env = await paraIA(img, 1400);
    const desc = await perguntarJSON({ sistema: SISTEMA_MINHAS, imagens: [{ b64: env.b64 }], schema: SCHEMA_DESC, texto: `Foto de um colecionador (${env.w}x${env.h} px). Liste as moedas visíveis (no máximo 2 — normalmente uma, ou anverso e reverso lado a lado).
Para cada moeda: "caixa" = retângulo justo em pixels desta imagem; "lado" = anverso ou reverso (ou indeterminado); "legendas" exatamente como gravadas; "ano_gravado" como aparece (ou null) e "ano_numero" se legível; "anomalias_visiveis" = carimbos, dupla cunhagem, descentrada, data emendada, cunho quebrado etc., ou "nenhuma".
Se não houver moeda, "moedas": [] e explique em "observacao".` });
    if (!desc) return 'a IA não respondeu';
    if (!desc.moedas.length) return 'nenhuma moeda encontrada (' + desc.observacao + ')';
    const partes = [];
    for (const m of desc.moedas.slice(0, 2)) {
      const recorte = await recortar(img, env, m.caixa, 1400);
      const rimg = await abrirImagem(recorte);
      const renv = await paraIA(rimg, 1400);
      const cands = App.estado.tipos.map((t) => [t, pontuar(t, m)]).sort((a, b) => b[1] - a[1]).slice(0, 15).map((x) => x[0]);
      const e = await perguntarJSON({ sistema: SISTEMA_MINHAS, imagens: [{ b64: renv.b64 }], schema: SCHEMA_ESC, texto: `Leitura preliminar: ${JSON.stringify({ pais: m.pais, denominacao: m.denominacao, ano: m.ano_gravado, metal: m.metal_aparente, legendas: m.legendas, desenho: m.desenho, anomalias: m.anomalias_visiveis, lado: m.lado })}

Tipos candidatos do catálogo:
${cands.map((t) => descreverTipo(t, { curto: true, comDatas: true, comVariantes: true })).join('\n\n')}

Responda: "tipo_id" (ou null se nenhum serve); "data_chave" exata do ano gravado (ou null; se o ano cai numa faixa listada, a chave da faixa); "variante_id" só se a foto mostrar claramente a variante (senão null); "lado"; "confianca" (alta = legenda e data lidas e conferidas; media = desenho confere, detalhe ilegível; baixa = palpite); "motivo" numa frase.` });
      if (!e) { partes.push('a IA não respondeu na escolha'); continue; }
      const t = App.estado.tipos.find((x) => x.id === e.tipo_id);
      const d = t && e.data_chave ? t.datas.find((x) => Schema.chaveData(x) === e.data_chave) : null;
      const v = t && e.variante_id ? t.variantes.find((x) => x.id === e.variante_id) : null;
      const lado = e.lado || (m.lado === 'reverso' ? 'reverso' : 'anverso');
      const nome = t ? (t.titulo || t.id) + (d ? ' · ' + d.ano_texto : '') + (v ? ' · ' + v.titulo : '') : 'não identificada';
      if (!t) { partes.push('não identifiquei no catálogo (' + e.motivo + ')'); continue; }
      const verificacao = { por: 'IA (' + modeloAtual() + ')', confianca: e.confianca, motivo: e.motivo, em: new Date().toISOString().slice(0, 10) };
      if (site) {
        // foto de catálogo de outro site: vai para o Tipo (ou variante); se o Tipo já tem foto sua desse lado, vai para a data
        let alvo = v ? t.id + '#var:' + v.id : t.id;
        if (!v && d) { const atual = await DB.get('imagens', t.id + '|' + lado); if (atual && (!atual.credito || atual.credito.origem === 'colecao')) alvo = t.id + '#data:' + Schema.chaveData(d); }
        const credito = { origem: 'referencia', fonte: site.fonte, autor: site.fonte, licenca: 'uso pessoal — direitos de ' + site.fonte, url_origem: site.url || null, verificacao };
        const it = { alvo, lado, blob: recorte, credito, titulo: nome + ' — ' + lado + ' (' + site.fonte + ')', motivo: e.motivo, tipoId: t.id };
        if (e.confianca === 'baixa') { adicionarRevisar(it); partes.push(nome + ': dúvida (ver "Para conferir")'); continue; }
        const rel = await gravar(alvo, lado, recorte, credito);
        if (rel.fotosPreservadas) { partes.push(nome + ' — ' + lado + ': já tem foto sua nesse lugar, mantida'); continue; }
        registrarGravada({ ids: [alvo + '|' + lado], blob: recorte, titulo: it.titulo, motivo: e.motivo, credito });
        partes.push(`✓ ${nome} — ${lado} (${e.confianca})`);
        continue;
      }
      const alvo = v ? t.id + '#var:' + v.id : d ? t.id + '#data:' + Schema.chaveData(d) : t.id;
      const credito = { origem: 'colecao', fonte: 'Foto própria', possuo: $('#ia-possuo').checked, verificacao };
      if (e.confianca === 'baixa') { adicionarRevisar({ alvo, lado, blob: recorte, credito, titulo: nome + ' — ' + lado, motivo: e.motivo, tipoId: t.id }); partes.push(nome + ': dúvida (ver "Para conferir")'); continue; }
      await gravarComTipo({ alvo, lado, blob: recorte, credito, titulo: nome + ' — ' + lado, motivo: e.motivo, tipoId: t.id });
      partes.push(`✓ ${nome} — ${lado} (${e.confianca})`);
    }
    await talvezRecarregar();
    return partes.join(' · ');
  }

  async function iniciarMinhas(arquivos) {
    const fotos = Array.from(arquivos).filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name));
    if (!fotos.length) return log('Nenhuma imagem selecionada.', 'aviso');
    const c = lerConfDoFormulario();
    await executar(fotos, c, async (f) => {
      try { log(`${f.name}: ${await processarFoto(f)}`); }
      catch (e) { log(`${f.name}: erro — ${e.message}`, 'erro'); if (e.fatal) parar = true; }
    });
  }

  /* ---------- fotos de outros sites (o usuário copia/salva a imagem; o navegador não baixa de sites quaisquer) ---------- */
  let filaSite = [];
  let siteRodando = false;
  function dadosSite() {
    const fonte = $('#ia-site-nome').value.trim();
    const url = $('#ia-site-url').value.trim();
    localStorage.setItem('iaSite', JSON.stringify({ fonte, url }));
    return { fonte: fonte || 'site não informado', url: /^https?:\/\//i.test(url) ? url : null };
  }
  /** Lê as imagens de um .zip (sem bibliotecas: usa o descompactador do próprio navegador). */
  async function imagensDoZip(arq) {
    const buf = new Uint8Array(await arq.arrayBuffer()); const dv = new DataView(buf.buffer);
    let fim = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    if (fim < 0) throw new Error('arquivo .zip inválido');
    const total = dv.getUint16(fim + 10, true); let p = dv.getUint32(fim + 16, true); const saida = [];
    const dec = new TextDecoder();
    for (let k = 0; k < total; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
      const nome = dec.decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const ext = (nome.match(/\.(jpe?g|png|webp|gif|avif)$/i) || [])[1];
      if (!ext || /(^|\/)(__MACOSX|\.)/.test(nome)) continue;
      const ini = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true);
      let dados = buf.subarray(ini, ini + tam);
      if (metodo === 8) dados = new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (metodo !== 0) continue;
      const tipo = 'image/' + ext.toLowerCase().replace('jpg', 'jpeg');
      saida.push(new File([dados], nome.split('/').pop(), { type: tipo }));
    }
    return saida;
  }
  async function receberSite(arquivos, urlSolta) {
    let lista = Array.from(arquivos || []);
    for (const z of lista.filter((f) => /\.zip$/i.test(f.name) || /zip/.test(f.type))) {
      try { const imgs = await imagensDoZip(z); log(`${z.name}: ${imgs.length} imagem(ns) dentro do .zip.`, 'ok'); lista = lista.concat(imgs); }
      catch (e) { log(`${z.name}: não consegui abrir o .zip (${e.message}).`, 'erro'); }
    }
    let fotos = lista.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name));
    const n0 = fotos.length;
    fotos = fotos.filter((f) => f.size >= 6000); // ícones, logotipos e miniaturas minúsculas
    if (n0 > fotos.length) log(`${n0 - fotos.length} imagem(ns) muito pequena(s) ignorada(s) (ícones/miniaturas).`, 'aviso');
    if (!fotos.length) {
      if (urlSolta) log('Veio só o endereço da imagem, sem a imagem. O navegador não pode baixar de outros sites. Clique com o botão direito na foto → "Copiar imagem" e aperte Ctrl+V aqui, ou salve a foto e arraste o arquivo.', 'aviso');
      else log('Nenhuma imagem recebida.', 'aviso');
      return;
    }
    const site = dadosSite();
    if (urlSolta && !site.url) site.url = urlSolta;
    fotos.forEach((f, i) => filaSite.push({ f, site, nome: f.name && f.name !== 'image.png' ? f.name : 'imagem colada ' + new Date().toLocaleTimeString('pt-BR') + (fotos.length > 1 ? ' #' + (i + 1) : '') }));
    if (!siteRodando) processarFilaSite();
  }
  async function processarFilaSite() {
    if (rodando) { log('Espere a busca em andamento terminar; a imagem fica na fila.', 'aviso'); setTimeout(() => { if (filaSite.length && !siteRodando) processarFilaSite(); }, 3000); return; }
    siteRodando = true;
    while (filaSite.length) {
      const lote = filaSite; filaSite = [];
      await executar(lote, lerConfDoFormulario(), async (x) => {
        try { log(`${x.nome} (${x.site.fonte}): ${await processarFoto(x.f, x.site)}`); }
        catch (e) { log(`${x.nome}: erro — ${e.message}`, 'erro'); if (e.fatal) parar = true; }
      });
    }
    siteRodando = false;
  }
  function abaAtiva() { const b = document.querySelector('#dlg-ia .abas button.ativa'); return b && b.dataset.aba; }

  /* ---------- execução com barra de progresso ---------- */
  async function executar(itens, c, fn) {
    if (rodando) { log('Já há uma busca em andamento. Espere terminar (ou clique em Parar) e tente de novo.', 'aviso'); return; }
    rodando = true; parar = false; numistaOk = true;
    uso.chamadas = uso.entrada = uso.saida = 0;
    const t0 = Date.now(); let feitos = 0;
    botoes(true);
    progresso(0, itens.length, t0);
    log(`Iniciando ${itens.length} item(ns), ${c.paralelo} por vez, com ${c.provedor === 'claude' ? 'Claude' : 'Gemini'} (${modeloAtual()}).`, 'ok');
    await emParalelo(itens, c.paralelo, async (it) => { await fn(it); feitos++; progresso(feitos, itens.length, t0); });
    await talvezRecarregar(true);
    log(`${parar ? 'Parado' : 'Concluído'}: ${feitos} de ${itens.length} em ${Math.round((Date.now() - t0) / 1000)} s · ${uso.chamadas} chamadas à IA · ${uso.entrada.toLocaleString('pt-BR')} tokens de entrada, ${uso.saida.toLocaleString('pt-BR')} de saída.`, 'ok');
    rodando = false; botoes(false);
  }

  /* ---------- interface ---------- */
  function modeloAtual() { const c = conf(); return c.provedor === 'claude' ? c.modeloClaude : c.modeloGemini; }

  function log(msg, cls) {
    const el = $('#ia-log'); if (!el) return;
    const li = document.createElement('li'); if (cls) li.className = cls;
    li.textContent = new Date().toLocaleTimeString('pt-BR') + ' — ' + msg;
    el.prepend(li);
  }
  function progresso(feitos, total, t0) {
    const p = $('#ia-progresso'); if (!p) return;
    p.max = total; p.value = feitos;
    const seg = (Date.now() - t0) / 1000; const resta = feitos ? Math.round(seg / feitos * (total - feitos)) : 0;
    $('#ia-status').textContent = `${feitos}/${total}` + (feitos && feitos < total ? ` · faltam ~${resta < 60 ? resta + ' s' : Math.round(resta / 60) + ' min'}` : '');
  }
  function botoes(ocupado) {
    ['#ia-btn-ref', '#ia-btn-minhas', '#ia-btn-site'].forEach((s) => { const b = $(s); if (b) b.disabled = ocupado; });
    const b = $('#ia-btn-parar'); if (b) b.hidden = !ocupado;
  }
  /* ---------- galeria: gravadas nesta sessão e "Para conferir" ---------- */

  /** Grava uma foto da sua peça; se o Tipo ainda não tem foto desse lado, ela vira também a foto do Tipo. */
  async function gravarComTipo(it) {
    const ids = [it.alvo + '|' + it.lado];
    const rel = await gravar(it.alvo, it.lado, it.blob, it.credito);
    if (it.tipoId && it.alvo !== it.tipoId && ['anverso', 'reverso'].includes(it.lado) && !(await DB.get('imagens', it.tipoId + '|' + it.lado))) {
      await gravar(it.tipoId, it.lado, it.blob, Object.assign({}, it.credito, { possuo: false }));
      ids.push(it.tipoId + '|' + it.lado);
    }
    if (!rel.fotosPreservadas) registrarGravada({ ids, blob: it.blob, titulo: it.titulo, motivo: it.motivo, credito: it.credito, possuoAlvo: rel.possuoMarcados ? it.alvo : null });
    return rel;
  }

  function registrarGravada(item) {
    // uma foto nova no mesmo lugar substitui a anterior: a anterior sai da galeria (já não está no catálogo)
    for (let k = gravadas.length - 1; k >= 0; k--) {
      gravadas[k].ids = gravadas[k].ids.filter((id) => !item.ids.includes(id));
      if (!gravadas[k].ids.length) gravadas.splice(k, 1);
    }
    item.url = URL.createObjectURL(item.blob);
    gravadas.unshift(item);
    renderGaleria();
  }
  function adicionarRevisar(item) { item.url = URL.createObjectURL(item.blob); revisar.push(item); renderRevisar(); }

  /** Tira do catálogo uma foto gravada pela IA (só se ainda for a da IA) e desfaz o "possuo" que ela marcou. */
  async function excluirGravada(item) {
    for (const id of item.ids) {
      const reg = await DB.get('imagens', id);
      if (reg && reg.credito) await Imagens.remover(id);
    }
    if (item.possuoAlvo) {
      const col = await DB.get('colecao', item.possuoAlvo);
      if (col && col.possuo) { delete col.possuo; await DB.put('colecao', col); }
    }
    gravadas.splice(gravadas.indexOf(item), 1);
  }
  async function aceitarRevisar(item) {
    revisar.splice(revisar.indexOf(item), 1);
    if (item.credito.origem === 'colecao') await gravarComTipo(item);
    else {
      const rel = await gravar(item.alvo, item.lado, item.blob, item.credito);
      if (!rel.fotosPreservadas) registrarGravada({ ids: [item.alvo + '|' + item.lado], blob: item.blob, titulo: item.titulo, motivo: item.motivo, credito: item.credito });
    }
    const g = gravadas[0]; if (g && g.blob === item.blob) g.mantida = true;
  }
  function descartarRevisar(item) { revisar.splice(revisar.indexOf(item), 1); }

  function cartaoMini(item, aoAbrir, aoMarcar) {
    const d = document.createElement('div');
    d.className = 'ia-mini' + (item.sel ? ' sel' : '') + (item.mantida ? ' mantida' : '');
    d.title = item.titulo + ' — clique para ampliar';
    const img = document.createElement('img'); img.src = item.url; img.alt = item.titulo;
    img.addEventListener('click', aoAbrir);
    const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = !!item.sel; chk.title = 'Selecionar';
    chk.addEventListener('change', () => { item.sel = chk.checked; aoMarcar(); });
    d.append(img, chk);
    if (item.mantida) { const ok = document.createElement('span'); ok.className = 'ia-ok'; ok.textContent = '✓'; d.append(ok); }
    return d;
  }

  function renderGaleria() {
    const box = $('#ia-minis'); if (!box) return;
    box.innerHTML = '';
    gravadas.forEach((it, i) => box.append(cartaoMini(it, () => abrirVisor('gravadas', i), renderGaleria)));
    const n = gravadas.filter((x) => x.sel).length;
    $('#ia-galeria-barra').hidden = !gravadas.length;
    $('#ia-galeria-info').textContent = `${gravadas.length} foto(s) gravada(s) nesta sessão · clique numa foto para ampliar`;
    $('#ia-btn-excluir-sel').textContent = 'Excluir selecionadas' + (n ? ' (' + n + ')' : '');
    $('#ia-btn-excluir-sel').disabled = !n;
    $('#ia-btn-manter-sel').disabled = !n;
  }

  function renderRevisar() {
    const box = $('#ia-revisar'); if (!box) return;
    $('#ia-n-revisar').textContent = revisar.length ? ' (' + revisar.length + ')' : '';
    box.innerHTML = '';
    if (!revisar.length) { box.innerHTML = '<p class="nota">Nada para conferir. Quando a IA tiver dúvida, a foto aparece aqui para você aceitar ou descartar.</p>'; }
    revisar.forEach((it, i) => box.append(cartaoMini(it, () => abrirVisor('revisar', i), renderRevisar)));
    const n = revisar.filter((x) => x.sel).length;
    $('#ia-revisar-barra').hidden = !revisar.length;
    $('#ia-btn-aceitar-sel').textContent = 'Aceitar selecionadas' + (n ? ' (' + n + ')' : '');
    $('#ia-btn-aceitar-sel').disabled = !n;
    $('#ia-btn-descartar-sel').disabled = !n;
  }

  async function emLote(lista, fn) {
    const sel = lista.filter((x) => x.sel);
    for (const it of sel) { it.sel = false; await fn(it); }
    renderGaleria(); renderRevisar();
    await talvezRecarregar(true);
    return sel.length;
  }

  /* ---------- visor ampliado ---------- */
  let visor = { lista: 'gravadas', i: 0 };
  const listaDe = (nome) => (nome === 'revisar' ? revisar : gravadas);

  function abrirVisor(lista, i) {
    visor = { lista, i };
    renderVisor();
    const dlg = $('#dlg-ia-ver'); if (!dlg.open) dlg.showModal();
  }
  function renderVisor() {
    const lista = listaDe(visor.lista);
    if (!lista.length) { $('#dlg-ia-ver').close(); return; }
    visor.i = Math.max(0, Math.min(visor.i, lista.length - 1));
    const it = lista[visor.i];
    const c = it.credito || {}, v = c.verificacao || {};
    $('#ia-ver-img').src = it.url;
    $('#ia-ver-titulo').textContent = it.titulo;
    $('#ia-ver-pos').textContent = `${visor.i + 1} de ${lista.length}` + (visor.lista === 'revisar' ? ' · para conferir' : ' · gravada no catálogo') + (it.mantida ? ' · ✓ mantida' : '');
    $('#ia-ver-info').innerHTML =
      `<p><b>Por que a IA escolheu:</b> ${esc(it.motivo || '—')}</p>` +
      `<p class="nota">Confiança: ${esc(v.confianca || '—')} · ${c.origem === 'colecao' ? 'foto da sua moeda' : 'foto de catálogo: ' + esc(c.fonte || '') + (c.autor ? ' · ' + esc(c.autor) : '') + (c.licenca ? ' · ' + esc(c.licenca) : '')}` +
      (c.url_origem ? ` · <a href="${esc(c.url_origem)}" target="_blank" rel="noopener">ver origem</a>` : '') + '</p>';
    const ehRev = visor.lista === 'revisar';
    $('#ia-ver-sim').textContent = ehRev ? '✓ Aceitar e gravar' : '✓ Manter';
    $('#ia-ver-nao').textContent = ehRev ? '✕ Descartar' : '🗑 Excluir do catálogo';
    $('#ia-ver-ant').disabled = visor.i === 0;
    $('#ia-ver-prox').disabled = visor.i >= lista.length - 1;
  }
  async function visorDecidir(aceitar) {
    const lista = listaDe(visor.lista);
    const it = lista[visor.i]; if (!it) return;
    if (visor.lista === 'revisar') {
      if (aceitar) await aceitarRevisar(it); else descartarRevisar(it);
    } else if (aceitar) {
      it.mantida = true; visor.i++;
    } else {
      await excluirGravada(it);
    }
    renderGaleria(); renderRevisar();
    await talvezRecarregar(true);
    renderVisor();
  }

  function ligarGaleria() {
    $('#ia-btn-todas').addEventListener('click', () => { const todas = gravadas.every((x) => x.sel); gravadas.forEach((x) => { x.sel = !todas; }); renderGaleria(); });
    $('#ia-btn-excluir-sel').addEventListener('click', async () => {
      const n = gravadas.filter((x) => x.sel).length;
      if (!n || !confirm(`Excluir do catálogo ${n} foto(s) selecionada(s)?`)) return;
      await emLote(gravadas, excluirGravada); log(`${n} foto(s) excluída(s) do catálogo.`, 'aviso');
    });
    $('#ia-btn-manter-sel').addEventListener('click', async () => { await emLote(gravadas, async (x) => { x.mantida = true; }); });
    $('#ia-btn-todas-rev').addEventListener('click', () => { const todas = revisar.every((x) => x.sel); revisar.forEach((x) => { x.sel = !todas; }); renderRevisar(); });
    $('#ia-btn-aceitar-sel').addEventListener('click', async () => { const n = await emLote(revisar, aceitarRevisar); log(`${n} foto(s) aceita(s) e gravada(s).`, 'ok'); });
    $('#ia-btn-descartar-sel').addEventListener('click', async () => { const n = await emLote(revisar, async (x) => descartarRevisar(x)); log(`${n} foto(s) descartada(s).`, 'aviso'); });
    $('#ia-ver-sim').addEventListener('click', () => visorDecidir(true));
    $('#ia-ver-nao').addEventListener('click', () => visorDecidir(false));
    $('#ia-ver-ant').addEventListener('click', () => { visor.i--; renderVisor(); });
    $('#ia-ver-prox').addEventListener('click', () => { visor.i++; renderVisor(); });
    $('#ia-ver-fechar').addEventListener('click', () => $('#dlg-ia-ver').close());
    $('#dlg-ia-ver').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { visor.i--; renderVisor(); }
      else if (e.key === 'ArrowRight') { visor.i++; renderVisor(); }
      else if (e.key === 'Delete') visorDecidir(false);
      else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') visorDecidir(true);
    });
  }

  function lerConfDoFormulario() {
    const c = conf();
    c.provedor = $('#ia-provedor').value;
    c.chaveGemini = $('#ia-chave-gemini').value.trim();
    c.modeloGemini = $('#ia-modelo-gemini').value.trim() || PADRAO.modeloGemini;
    c.chaveClaude = $('#ia-chave-claude').value.trim();
    c.modeloClaude = $('#ia-modelo-claude').value.trim() || PADRAO.modeloClaude;
    c.chaveNumista = $('#ia-chave-numista').value.trim();
    c.paralelo = Math.min(8, Math.max(1, Number($('#ia-paralelo').value) || 4));
    c.soLivre = $('#ia-livre').checked;
    salvarConf(c);
    return c;
  }
  function preencherFormulario() {
    const c = conf();
    $('#ia-provedor').value = c.provedor;
    $('#ia-chave-gemini').value = c.chaveGemini; $('#ia-modelo-gemini').value = c.modeloGemini;
    $('#ia-chave-claude').value = c.chaveClaude; $('#ia-modelo-claude').value = c.modeloClaude;
    $('#ia-chave-numista').value = c.chaveNumista; $('#ia-paralelo').value = c.paralelo; $('#ia-livre').checked = c.soLivre;
    trocarAba(c.chaveGemini || c.chaveClaude ? 'ref' : 'conf');
  }
  function trocarAba(aba) {
    document.querySelectorAll('#dlg-ia .abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === aba));
    document.querySelectorAll('#dlg-ia .ia-aba').forEach((s) => { s.hidden = s.dataset.aba !== aba; });
  }

  function abrir() {
    preencherFormulario(); renderRevisar(); renderGaleria();
    const per = App.estado.periodos.find((p) => p.id === App.estado.periodoAtual);
    $('#ia-escopo').options[0].textContent = 'Período selecionado' + (per ? ' (' + per.nome + ')' : '');
    $('#dlg-ia').showModal();
  }

  function ligar() {
    const dlg = $('#dlg-ia'); if (!dlg) return;
    dlg.querySelectorAll('.abas button').forEach((b) => b.addEventListener('click', () => trocarAba(b.dataset.aba)));
    $('#ia-btn-salvar').addEventListener('click', () => { lerConfDoFormulario(); log('Configuração salva.', 'ok'); trocarAba('ref'); });
    $('#ia-btn-ref').addEventListener('click', () => iniciarReferencias());
    $('#ia-btn-minhas').addEventListener('click', () => $('#ia-arquivos').click());
    $('#ia-arquivos').addEventListener('change', (e) => { iniciarMinhas(e.target.files); e.target.value = ''; });
    const zona = $('#ia-soltar');
    zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('arrastando'); });
    zona.addEventListener('dragleave', () => zona.classList.remove('arrastando'));
    zona.addEventListener('drop', (e) => { e.preventDefault(); zona.classList.remove('arrastando'); iniciarMinhas(e.dataTransfer.files); });
    $('#ia-btn-parar').addEventListener('click', () => { parar = true; log('Parando depois dos itens em andamento…', 'aviso'); });
    $('#ia-btn-fechar').addEventListener('click', () => { if (rodando && !confirm('A busca continua rodando em segundo plano enquanto o app estiver aberto. Fechar a janela mesmo assim?')) return; dlg.close(); });
    dlg.addEventListener('cancel', (e) => { if (rodando) e.preventDefault(); });
    ligarGaleria();
    // De outros sites
    const sv = JSON.parse(localStorage.getItem('iaSite') || '{}');
    $('#ia-site-nome').value = sv.fonte || ''; $('#ia-site-url').value = sv.url || '';
    $('#ia-btn-site').addEventListener('click', () => $('#ia-site-arquivos').click());
    $('#ia-site-arquivos').addEventListener('change', (e) => { receberSite(e.target.files); e.target.value = ''; });
    const zs = $('#ia-site-soltar');
    zs.addEventListener('dragover', (e) => { e.preventDefault(); zs.classList.add('arrastando'); });
    zs.addEventListener('dragleave', () => zs.classList.remove('arrastando'));
    zs.addEventListener('drop', (e) => {
      e.preventDefault(); zs.classList.remove('arrastando');
      const url = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split('\n')[0].trim();
      receberSite(e.dataTransfer.files, /^https?:/i.test(url) ? url : null);
    });
    document.addEventListener('paste', (e) => {
      if (!dlg.open || abaAtiva() !== 'site') return;
      if (e.target && e.target.matches && e.target.matches('input, textarea')) return;
      const arqs = Array.from(e.clipboardData.items || []).filter((i) => i.kind === 'file' && /^image\//.test(i.type)).map((i) => i.getAsFile()).filter(Boolean);
      const txt = (e.clipboardData.getData('text/plain') || '').trim();
      e.preventDefault();
      receberSite(arqs, /^https?:/i.test(txt) ? txt : null);
    });
  }

  window.IA = { abrir };
  document.addEventListener('DOMContentLoaded', ligar);
})();
