/* app.js — interface do catálogo. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const estado = {
    periodos: [],
    tipos: [],
    periodoAtual: localStorage.getItem('periodoAtual') || null,
    fotosPorAlvo: new Map(),
    colecao: new Map(),
    tipoAberto: null,
    abaAberta: 'album'
  };

  /* ---------- utilidades ---------- */
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    filhos.flat().forEach((f) => { if (f !== null && f !== undefined && f !== false) el.append(f.nodeType ? f : document.createTextNode(String(f))); });
    return el;
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
  }
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function fmtTiragem(t) { return Number.isInteger(t) ? t.toLocaleString('pt-BR') : t; }
  const alvoData = (tipoId, d) => tipoId + '#data:' + Schema.chaveData(d);
  const alvoVar = (tipoId, v) => tipoId + '#var:' + v.id;

  function mensagem(titulo, corpo, botoes) {
    const dlg = $('#dlg-msg');
    $('#msg-titulo').textContent = titulo;
    const c = $('#msg-corpo'); c.innerHTML = '';
    if (typeof corpo === 'string') c.innerHTML = corpo; else c.append(corpo);
    const m = $('#msg-botoes'); m.innerHTML = '';
    (botoes || [{ valor: 'ok', texto: 'OK', classe: 'primario' }]).forEach((b) => m.append(h('button', { value: b.valor, class: b.classe || '' }, b.texto)));
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise((res) => dlg.addEventListener('close', () => res(dlg.returnValue), { once: true }));
  }
  const confirmar = (titulo, texto, ok) => mensagem(titulo, '<p>' + texto + '</p>', [{ valor: 'nao', texto: 'Cancelar' }, { valor: 'sim', texto: ok || 'Confirmar', classe: 'primario perigo-b' }]).then((r) => r === 'sim');

  function htmlValidacao(v) {
    let s = '';
    if (v.erros.length) s += '<p class="erro"><strong>' + v.erros.length + ' erro(s):</strong></p><ul class="lista-erros">' + v.erros.slice(0, 60).map((e) => '<li>' + esc(e) + '</li>').join('') + (v.erros.length > 60 ? '<li>…</li>' : '') + '</ul>';
    if (v.avisos.length) s += '<p class="aviso"><strong>' + v.avisos.length + ' aviso(s):</strong></p><ul class="lista-erros">' + v.avisos.slice(0, 30).map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul>';
    if (!s) s = '<p class="ok">Arquivo válido.</p>';
    return s;
  }

  /* ---------- carga ---------- */
  async function recarregar() {
    estado.periodos = (await DB.todos('periodos')).sort((a, b) => (a.ordem ?? a.inicio) - (b.ordem ?? b.inicio) || a.inicio - b.inicio);
    estado.tipos = await DB.todos('tipos');
    estado.fotosPorAlvo = await Imagens.contagemPorAlvo();
    estado.colecao = new Map((await DB.todos('colecao')).map((c) => [c.alvo, c]));
    if (!estado.periodos.some((p) => p.id === estado.periodoAtual)) estado.periodoAtual = estado.periodos[0] ? estado.periodos[0].id : null;
    preencherFiltros();
    renderPeriodos();
    renderGrade();
    document.dispatchEvent(new Event('catalogo:atualizado'));
  }

  function preencherFiltros() {
    const cat = $('#f-categoria'), met = $('#f-metal');
    const vCat = cat.value, vMet = met.value;
    cat.length = 1; met.length = 1;
    cat.append(h('option', { value: '__provas' }, '★ Provas, ensaios e provas de material'));
    Object.entries(Schema.CATEGORIAS).forEach(([k, v]) => cat.append(h('option', { value: k }, v)));
    const metais = new Set(estado.tipos.map((t) => metalBase(t.tecnico && t.tecnico.metal)));
    Array.from(metais).sort().forEach((m) => met.append(h('option', { value: m }, m)));
    cat.value = vCat; met.value = vMet;
  }
  function metalBase(m) { return String(m || '—').replace(/\s*\(.*\)\s*/, '').trim(); }

  function renderPeriodos() {
    const ul = $('#lista-periodos'); ul.innerHTML = '';
    ul.append(h('li', {}, h('button', { class: estado.periodoAtual === '*' ? 'ativo' : '', onclick: () => selecionarPeriodo('*') }, 'Todos os períodos', h('span', { class: 'cont' }, estado.tipos.length))));
    estado.periodos.forEach((p) => {
      const n = estado.tipos.filter((t) => t.periodoId === p.id).length;
      ul.append(h('li', {}, h('button', { class: estado.periodoAtual === p.id ? 'ativo' : '', onclick: () => selecionarPeriodo(p.id), title: p.nome },
        h('span', { class: 'nome' }, p.nome), h('span', { class: 'anos' }, p.inicio + '–' + p.fim), h('span', { class: 'cont' }, n))));
    });
    const painel = $('#painel-periodo'); painel.innerHTML = '';
    const p = estado.periodos.find((x) => x.id === estado.periodoAtual);
    if (p) {
      painel.append(h('h2', {}, 'Sobre o período'));
      if (p.descricao) painel.append(h('p', {}, p.descricao));
      if (p.aviso_metodologico) painel.append(h('details', {}, h('summary', {}, 'Aviso metodológico'), h('p', {}, p.aviso_metodologico)));
      painel.append(h('p', { class: 'nota' }, 'Pacote ' + (p.versao_pacote || 's/ versão') + ' · atualizado em ' + new Date(p.atualizado_em).toLocaleString('pt-BR')));
    }
  }

  function selecionarPeriodo(id) {
    estado.periodoAtual = id; localStorage.setItem('periodoAtual', id);
    renderPeriodos(); renderGrade();
  }

  function textoBusca(t) {
    return semAcento([t.id, t.titulo, t.familia, t.autoridade, t.historia, t.anverso, t.reverso,
      (t.denominacoes || []).join(' '), t.origem && t.origem.pais, (t.origem && t.origem.casas_da_moeda || []).join(' '),
      t.tecnico && t.tecnico.metal,
      (t.datas || []).map((d) => [d.ano_texto, d.letra_monetaria, d.nota_historica].join(' ')).join(' '),
      (t.variantes || []).map((v) => [v.titulo, v.descricao_tecnica, Schema.ANOMALIAS[v.tipo_anomalia]].join(' ')).join(' ')
    ].join(' '));
  }

  function possuiAlgo(t) {
    if ((estado.colecao.get(t.id) || {}).possuo) return true;
    return (t.datas || []).some((d) => (estado.colecao.get(alvoData(t.id, d)) || {}).possuo) ||
      (t.variantes || []).some((v) => (estado.colecao.get(alvoVar(t.id, v)) || {}).possuo);
  }

  function tiposFiltrados() {
    const q = semAcento($('#busca').value.trim());
    const termos = q ? q.split(/\s+/) : [];
    const cat = $('#f-categoria').value, met = $('#f-metal').value, ori = $('#f-origem').value, conf = $('#f-confianca').value;
    const comVar = $('#f-com-variantes').checked, semFoto = $('#f-sem-foto').checked, possuo = $('#f-possuo').checked;
    return estado.tipos.filter((t) => {
      if (estado.periodoAtual && estado.periodoAtual !== '*' && t.periodoId !== estado.periodoAtual) return false;
      if (cat === '__provas') { if (!Schema.CATEGORIAS_PROVA.includes(t.categoria) && !(t.datas || []).some((d) => d.acabamento && d.acabamento !== 'circulacao')) return false; }
      else if (cat && t.categoria !== cat) return false;
      if (met && metalBase(t.tecnico && t.tecnico.metal) !== met) return false;
      if (ori === 'nacional' && t.origem.estrangeira) return false;
      if (ori === 'estrangeira' && !t.origem.estrangeira) return false;
      if (conf && t.confianca !== conf) return false;
      if (comVar && !(t.variantes || []).length) return false;
      if (semFoto && estado.fotosPorAlvo.get(t.id)) return false;
      if (possuo && !possuiAlgo(t)) return false;
      if (termos.length) { const tx = textoBusca(t); if (!termos.every((x) => tx.includes(x))) return false; }
      return true;
    }).sort((a, b) => (a.periodo_emissao.inicio ?? 9999) - (b.periodo_emissao.inicio ?? 9999) || (a.titulo || '').localeCompare(b.titulo || ''));
  }

  /** Valor numérico de uma denominação (para ordenar 1 centavo < 5 centavos < 1 real). */
  function valorNum(t) {
    const d = semAcento((t.denominacoes || [])[0] || '');
    const m = d.match(/([\d.,]+)/);
    if (!m) return 1e12;
    let n = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
    if (/centavo/.test(d)) n /= 100;
    return n;
  }
  function ordemPeriodo(t) { const p = estado.periodos.find((x) => x.id === t.periodoId); return p ? (p.ordem ?? p.inicio) : 999; }

  async function renderGrade() {
    const lista = tiposFiltrados();
    const grade = $('#grade'); grade.innerHTML = '';
    $('#vazio').hidden = estado.tipos.length > 0;
    const nDatas = lista.reduce((a, t) => a + t.datas.length, 0);
    const nVars = lista.reduce((a, t) => a + t.variantes.length, 0);
    const nProvas = lista.filter((t) => Schema.CATEGORIAS_PROVA.includes(t.categoria)).length;
    $('#resumo').textContent = estado.tipos.length ? `${lista.length} moeda(s)/tipo(s) · ${nDatas} data(s) · ${nVars} variante(s)/erro(s)` + (nProvas ? ` · ${nProvas} prova(s)/ensaio(s)` : '') : '';
    // Agrupa por família (série) — cada família vira uma seção, com as moedas em ordem de valor.
    const familias = new Map();
    lista.forEach((t) => {
      const k = (t.periodoId || '') + '|' + (t.familia || 'Outras');
      if (!familias.has(k)) familias.set(k, []);
      familias.get(k).push(t);
    });
    const grupos = Array.from(familias.entries()).map(([k, ts]) => ({ nome: k.split('|')[1], ts: ts.sort((a, b) => valorNum(a) - valorNum(b) || (a.periodo_emissao.inicio ?? 9999) - (b.periodo_emissao.inicio ?? 9999)),
      ordem: [ordemPeriodo(ts[0]), Math.min(...ts.map((t) => t.periodo_emissao.inicio ?? 9999)), Schema.CATEGORIAS_PROVA.includes(ts[0].categoria) ? 2 : ts[0].categoria === 'moeda_comemorativa' ? 1 : 0] }));
    grupos.sort((a, b) => a.ordem[0] - b.ordem[0] || a.ordem[2] - b.ordem[2] || a.ordem[1] - b.ordem[1] || a.nome.localeCompare(b.nome));
    const agrupar = lista.length > 6 && grupos.length > 1;
    for (const g of grupos) {
      if (agrupar) {
        const nD = g.ts.reduce((a, t) => a + t.datas.length, 0);
        const nTem = g.ts.reduce((a, t) => a + t.datas.filter((d) => (estado.colecao.get(alvoData(t.id, d)) || {}).possuo).length, 0);
        grade.append(h('h2', { class: 'grupo-titulo' }, g.nome, h('span', { class: 'nota' }, ` · ${g.ts.length} moeda(s) · ${nTem}/${nD} datas na coleção`)));
      }
      for (const t of g.ts) grade.append(cartao(t));
    }
    // miniaturas (assíncrono)
    for (const t of lista) {
      // Foto do Tipo; sem ela, a primeira data que tiver foto.
      let alvoMini = estado.fotosPorAlvo.get(t.id) ? t.id : null;
      if (!alvoMini) { const d = t.datas.find((x) => estado.fotosPorAlvo.get(alvoData(t.id, x))); if (d) alvoMini = alvoData(t.id, d); }
      if (!alvoMini) continue;
      const regs = await Imagens.listar(alvoMini);
      const reg = regs.find((r) => r.lado === 'anverso') || regs[0];
      const img = grade.querySelector('[data-tipo="' + CSS.escape(t.id) + '"] .mini');
      if (reg && img) { img.style.backgroundImage = 'url("' + Imagens.url(reg) + '")'; img.classList.add('tem'); }
    }
  }

  function cartao(t) {
    const per = t.periodo_emissao;
    const fotosDatas = t.datas.filter((d) => estado.fotosPorAlvo.get(alvoData(t.id, d))).length;
    const temDatas = t.datas.filter((d) => (estado.colecao.get(alvoData(t.id, d)) || {}).possuo).length;
    const pc = t.datas.length ? Math.round(100 * temDatas / t.datas.length) : 0;
    const especial = Schema.CATEGORIAS_PROVA.includes(t.categoria);
    return h('article', { class: 'cartao conf-' + t.confianca + (especial ? ' especial' : '') + (t._obsoleto ? ' obsoleto' : ''), 'data-tipo': t.id, tabindex: 0,
      onclick: () => abrirTipo(t.id), onkeydown: (e) => { if (e.key === 'Enter') abrirTipo(t.id); } },
      h('div', { class: 'mini metal-' + semAcento(metalBase(t.tecnico.metal)).replace(/[^a-z]/g, ''), 'data-valor': (t.denominacoes || [])[0] || '' }),
      h('div', { class: 'info' },
        h('div', { class: 'etiquetas' },
          h('span', { class: 'et cat-' + t.categoria }, Schema.CATEGORIAS[t.categoria]),
          t.origem.estrangeira ? h('span', { class: 'et est' }, t.origem.pais) : null,
          possuiAlgo(t) ? h('span', { class: 'et possuo' }, '✓ possuo') : null,
          (t.datas || []).some((d) => /rar[ií]ssim|muito rara|^rara/i.test(d.raridade || '')) ? h('span', { class: 'et rara' }, '★ rara') : null,
          t._obsoleto ? h('span', { class: 'et obs', title: 'Ficha antiga substituída por fichas individuais. Mova suas fotos para as novas fichas.' }, 'ficha antiga') : null),
        h('h3', {}, t.titulo || t.denominacoes.join(', ')),
        h('p', { class: 'meta' }, (per.texto || [per.inicio, per.fim].filter(Boolean).join('–')) + ' · ' + t.tecnico.metal),
        h('p', { class: 'contagens' },
          h('span', {}, t.datas.length + ' data(s)'),
          t.variantes.length ? h('span', {}, t.variantes.length + ' variante(s)') : null,
          h('span', { title: 'datas com foto' }, '📷 ' + fotosDatas + '/' + t.datas.length),
          h('span', { class: 'conf', title: 'confiança do registro' }, 'confiança ' + t.confianca)),
        t.datas.length ? h('div', { class: 'progresso-datas', title: temDatas + ' de ' + t.datas.length + ' datas na coleção' }, h('i', { style: 'width:' + pc + '%' }), h('span', {}, temDatas + '/' + t.datas.length)) : null));
  }

  /* ---------- detalhe do Tipo ---------- */
  async function abrirTipo(id, aba) {
    const t = estado.tipos.find((x) => x.id === id);
    if (!t) return;
    estado.tipoAberto = id;
    if (aba) estado.abaAberta = aba;
    const dlg = $('#dlg-tipo');
    await renderTipo(t);
    if (!dlg.open) dlg.showModal();
  }

  async function renderTipo(t) {
    const c = $('#tipo-conteudo'); c.innerHTML = '';
    const per = estado.periodos.find((p) => p.id === t.periodoId);
    const abas = [['album', 'Álbum de datas (' + t.datas.length + ')'], ['ficha', 'Ficha e história'], ['datas', 'Tabela'], ['variantes', 'Variantes e erros (' + t.variantes.length + ')'], ['colecao', 'Minha coleção'], ['json', 'JSON / editar']];
    c.append(
      h('header', { class: 'dlg-topo' },
        h('div', {},
          h('p', { class: 'nota' }, (per ? per.nome : t.periodoId) + ' · ' + t.id),
          h('h2', {}, t.titulo || t.denominacoes.join(', ')),
          h('div', { class: 'etiquetas' },
            h('span', { class: 'et cat-' + t.categoria }, Schema.CATEGORIAS[t.categoria]),
            t.familia ? h('span', { class: 'et' }, t.familia) : null,
            h('span', { class: 'et conf-et-' + t.confianca }, 'confiança ' + t.confianca))),
        h('button', { class: 'fechar', 'aria-label': 'Fechar', onclick: () => $('#dlg-tipo').close() }, '×')),
      t._obsoleto ? h('p', { class: 'aviso faixa-obs' }, 'Esta é uma ficha antiga (agrupadora), substituída por fichas individuais por valor e data. Ela foi mantida porque tem fotos ou dados da sua coleção: abra as fichas novas e coloque as fotos em cada data. Depois pode removê-la pela aba "JSON / editar".') : null,
      await blocoFotos(t.id, 'Fotos do Tipo', ['anverso', 'reverso', 'detalhe', 'borda']),
      h('nav', { class: 'abas' }, abas.map(([k, rot]) => h('button', { class: estado.abaAberta === k ? 'ativa' : '', onclick: () => { estado.abaAberta = k; renderTipo(t); } }, rot))),
      await conteudoAba(t, per));
  }

  async function conteudoAba(t, per) {
    switch (estado.abaAberta) {
      case 'album': return abaAlbum(t);
      case 'datas': return abaDatas(t);
      case 'variantes': return abaVariantes(t);
      case 'colecao': return abaColecao(t);
      case 'json': return abaJSON(t);
      default: return abaFicha(t, per);
    }
  }

  function linhaDef(rot, val) { return (val === null || val === undefined || val === '') ? null : h('div', { class: 'def' }, h('dt', {}, rot), h('dd', {}, val)); }

  function abaFicha(t, per) {
    const tec = t.tecnico || {};
    const fontes = (per && per.fontes) || [];
    const box = h('div', { class: 'aba' },
      h('div', { class: 'colunas' },
        h('dl', { class: 'defs' },
          linhaDef('Denominações', t.denominacoes.join(' · ')),
          linhaDef('Família', t.familia),
          linhaDef('Autoridade', t.autoridade),
          linhaDef('País / origem', t.origem.pais + (t.origem.estrangeira ? ' (estrangeira circulante)' : '')),
          linhaDef('Casas da moeda', (t.origem.casas_da_moeda || []).join(' · ')),
          linhaDef('Moeda hospedeira', t.origem.base_hospedeira),
          linhaDef('Emissão', t.periodo_emissao.texto || [t.periodo_emissao.inicio, t.periodo_emissao.fim].join('–')),
          linhaDef('Situação legal', t.situacao_legal)),
        h('dl', { class: 'defs' },
          linhaDef('Metal', tec.metal),
          linhaDef('Teor', tec.teor),
          linhaDef('Borda', tec.borda),
          linhaDef('Fabrico', tec.tecnica_fabrico),
          linhaDef('Obs. técnica', tec.observacao),
          linhaDef('Anverso', t.anverso),
          linhaDef('Reverso', t.reverso))),
      (tec.especificacoes_por_valor || []).length ? h('table', { class: 'tabela' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Valor'), h('th', {}, 'Peso (g)'), h('th', {}, 'Diâmetro (mm)'), h('th', {}, 'Observação'))),
        h('tbody', {}, tec.especificacoes_por_valor.map((s) => h('tr', {}, h('td', {}, s.valor), h('td', {}, s.peso_g == null ? '—' : String(s.peso_g).replace('.', ',')), h('td', {}, s.diametro_mm == null ? '—' : String(s.diametro_mm).replace('.', ',')), h('td', {}, s.observacao || ''))))) : null,
      t.historia ? h('section', {}, h('h3', {}, 'História'), h('p', {}, t.historia)) : null,
      t.notas_pesquisa ? h('section', { class: 'nota-pesquisa' }, h('h3', {}, 'Notas de pesquisa / a conferir'), h('p', {}, t.notas_pesquisa)) : null,
      (t.referencias || []).length ? h('section', {}, h('h3', {}, 'Referências'), h('ul', { class: 'refs' }, t.referencias.map((r) => {
        const f = fontes.find((x) => x.id === r);
        return h('li', {}, f ? (f.url ? h('a', { href: f.url, target: '_blank', rel: 'noopener' }, f.referencia) : f.referencia) : r);
      }))) : null);
    return box;
  }

  /* ---------- álbum: cada data com o seu lugar de foto ---------- */
  function rotuloData(d) {
    return d.ano_texto + (d.letra_monetaria ? ' · ' + d.letra_monetaria : '') + (d.acabamento && d.acabamento !== 'circulacao' ? ' · ' + (Schema.ACABAMENTOS[d.acabamento] || d.acabamento) : '');
  }

  async function abaAlbum(t) {
    const box = h('div', { class: 'aba album' });
    const nTem = t.datas.filter((d) => (estado.colecao.get(alvoData(t.id, d)) || {}).possuo).length;
    const nFoto = t.datas.filter((d) => estado.fotosPorAlvo.get(alvoData(t.id, d))).length;
    box.append(h('div', { class: 'album-topo' },
      h('p', {}, h('b', {}, nTem + ' de ' + t.datas.length), ' datas na coleção · ', h('b', {}, String(nFoto)), ' com foto'),
      h('p', { class: 'nota' }, 'Cada data tem o seu lugar de foto (anverso e reverso; "mais" abre detalhe e borda). Arraste a foto para o círculo ou clique no "+". Provas, ensaios e espécimes da mesma data têm lugar separado.'),
      h('button', { class: 'primario', onclick: () => formNovaData(t) }, '+ Adicionar data / prova / ensaio')));
    const grade = h('div', { class: 'album-grade' });
    for (const d of t.datas) {
      const alvo = alvoData(t.id, d);
      const col = estado.colecao.get(alvo) || {};
      const especial = d.acabamento && d.acabamento !== 'circulacao';
      const regs = await Imagens.listar(alvo);
      const slot = (lado) => {
        const reg = regs.find((r) => r.lado === lado);
        const el = h('div', { class: 'album-slot' + (reg ? ' cheio' : ''), title: reg ? Imagens.LADOS[lado] + ' — clique para ampliar' : Imagens.LADOS[lado] + ': clique ou arraste uma foto' },
          reg ? h('img', { src: Imagens.url(reg), alt: Imagens.LADOS[lado] + ' ' + d.ano_texto, onclick: () => verFoto(reg) })
            : h('button', { class: 'vazio-slot', onclick: () => escolherFoto(alvo, lado), 'aria-label': 'Adicionar ' + Imagens.LADOS[lado] }, '+'),
          h('span', { class: 'rot' }, lado === 'anverso' ? 'A' : 'R'));
        el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('arrastando'); });
        el.addEventListener('dragleave', () => el.classList.remove('arrastando'));
        el.addEventListener('drop', async (e) => { e.preventDefault(); el.classList.remove('arrastando'); const f = e.dataTransfer.files[0]; if (f) await gravarFoto(alvo, lado, f); });
        return el;
      };
      grade.append(h('article', { class: 'album-item' + (col.possuo ? ' possuo' : '') + (especial ? ' especial' : '') + (d.confirmada === false ? ' a-confirmar' : '') },
        h('header', {},
          h('span', { class: 'album-ano' }, d.ano_texto),
          d.letra_monetaria ? h('span', { class: 'et' }, d.letra_monetaria) : null,
          especial ? h('span', { class: 'et cat-moeda_de_prova' }, Schema.ACABAMENTOS[d.acabamento] || d.acabamento) : null,
          d.confirmada === false ? h('span', { class: 'et conf-et-baixa', title: 'Existência desta data ainda não confirmada em fonte primária' }, 'a confirmar') : null),
        h('div', { class: 'album-fotos' }, slot('anverso'), slot('reverso')),
        h('p', { class: 'album-tiragem', title: 'Tiragem' }, Number.isInteger(d.tiragem) ? fmtTiragem(d.tiragem) + ' peças' : 'tiragem não documentada'),
        d.raridade ? h('p', { class: 'album-rar' }, '★ ' + d.raridade) : null,
        d.nota_historica ? h('p', { class: 'nota album-nota' }, d.nota_historica) : null,
        h('footer', {},
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!col.possuo, onchange: async (e) => { await marcarPossuo(alvo, e.target.checked, t); renderTipo(t); } }), ' possuo'),
          h('select', { class: 'album-estado', title: 'Estado de conservação', onchange: (e) => salvarColecao(alvo, { estado: e.target.value }) },
            ['', 'MC', 'REG', 'BC', 'MBC', 'SOB', 'FC', 'FDC', 'PROVA'].map((x) => h('option', { value: x, selected: col.estado === x }, x || 'estado'))),
          h('button', { class: 'mini-btn', title: 'Todas as fotos desta data (detalhe, borda)', onclick: () => abrirFotosAlvo(t, alvo, t.titulo + ' — ' + rotuloData(d)) }, 'mais'))));
    }
    if (!t.datas.length) grade.append(h('p', { class: 'nota' }, 'Nenhuma data registrada ainda. Use "+ Adicionar data".'));
    box.append(grade);
    return box;
  }

  /** Expande "1998-2004, 2010, 2012" em [1998..2004, 2010, 2012]. */
  function expandirAnos(txt) {
    const out = [];
    String(txt || '').split(/[,;\s]+/).filter(Boolean).forEach((p) => {
      const m = p.match(/^(\d{3,4})\s*[-–]\s*(\d{3,4})$/);
      if (m) { for (let a = +m[1]; a <= +m[2] && out.length < 400; a++) out.push(String(a)); }
      else out.push(p);
    });
    return out;
  }

  function tipoLimpo(t) { const c = JSON.parse(JSON.stringify(t)); delete c.periodoId; delete c._local; delete c._obsoleto; return c; }

  async function formNovaData(t) {
    const form = h('div', { class: 'form-grade' },
      h('label', {}, 'Ano(s) — ex.: 2005 ou 1998-2004, 2010', h('input', { name: 'anos' })),
      h('label', {}, 'Letra monetária / marca (opcional)', h('input', { name: 'letra' })),
      h('label', {}, 'Acabamento', h('select', { name: 'acab' }, Object.entries(Schema.ACABAMENTOS).map(([k, v]) => h('option', { value: k }, v)))),
      h('label', {}, 'Tiragem (deixe vazio se não documentada)', h('input', { name: 'tiragem', type: 'number', min: 0 })),
      h('label', {}, 'Nota histórica (opcional)', h('input', { name: 'nota' })),
      h('label', { class: 'chk' }, h('input', { name: 'confirmada', type: 'checkbox', checked: true }), ' Data confirmada em fonte'),
      h('p', { class: 'erro', id: 'nd-erro' }));
    const r = await mensagem('Nova data em "' + (t.titulo || t.id) + '"', form, [{ valor: 'nao', texto: 'Cancelar' }, { valor: 'sim', texto: 'Adicionar', classe: 'primario' }]);
    if (r !== 'sim') return;
    const v = (n) => form.querySelector('[name=' + n + ']');
    const anos = expandirAnos(v('anos').value);
    if (!anos.length) return toast('Informe ao menos um ano.');
    const obj = tipoLimpo(t);
    const tir = v('tiragem').value === '' ? Schema.FRASE_TIRAGEM : parseInt(v('tiragem').value, 10);
    let n = 0;
    anos.forEach((a) => {
      const d = { ano: /^\d{3,4}$/.test(a) ? parseInt(a, 10) : null, ano_texto: a, letra_monetaria: v('letra').value.trim() || null, valores: [t.denominacoes[0]], tiragem: anos.length > 1 ? Schema.FRASE_TIRAGEM : tir, nota_historica: v('nota').value.trim() || null, raridade: null };
      if (v('acab').value !== 'circulacao') d.acabamento = v('acab').value;
      if (!v('confirmada').checked) d.confirmada = false;
      if (obj.datas.some((x) => Schema.chaveData(x) === Schema.chaveData(d))) return;
      obj.datas.push(d); n++;
    });
    obj.datas.sort((x, y) => (x.ano ?? 9999) - (y.ano ?? 9999) || String(x.ano_texto).localeCompare(String(y.ano_texto)));
    try {
      await Dados.salvarTipoEditado(t.periodoId, obj);
      await recarregar(); toast(n + ' data(s) adicionada(s).'); abrirTipo(t.id, 'album');
    } catch (e) { mensagem('Erro', e.validacao ? htmlValidacao(e.validacao) : '<p>' + esc(e.message) + '</p>'); }
  }

  function slugify(s) { return semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) || 'moeda'; }

  /** Cadastra uma moeda (Tipo) nova — inclusive prova, ensaio monetário ou prova de material. */
  async function formNovoTipo(categoriaInicial) {
    if (!estado.periodos.length) return toast('Importe ou instale um período primeiro.');
    const perSel = estado.periodos.find((p) => p.id === estado.periodoAtual) || estado.periodos[estado.periodos.length - 1];
    const form = h('div', { class: 'form-grade' },
      h('label', {}, 'Período', h('select', { name: 'per' }, estado.periodos.map((p) => h('option', { value: p.id, selected: p.id === perSel.id }, p.nome)))),
      h('label', {}, 'Categoria', h('select', { name: 'cat' }, Object.entries(Schema.CATEGORIAS).map(([k, v]) => h('option', { value: k, selected: k === (categoriaInicial || 'moeda_nacional') }, v)))),
      h('label', {}, 'Título (ex.: 10 centavos — D. Pedro I, ensaio em cobre)', h('input', { name: 'titulo' })),
      h('label', {}, 'Valor de face (ex.: 10 centavos)', h('input', { name: 'valor' })),
      h('label', {}, 'Família / série (ex.: Real — 2ª família)', h('input', { name: 'familia' })),
      h('label', {}, 'Metal', h('input', { name: 'metal' })),
      h('label', {}, 'Peso (g)', h('input', { name: 'peso', type: 'number', step: '0.01', min: 0 })),
      h('label', {}, 'Diâmetro (mm)', h('input', { name: 'diam', type: 'number', step: '0.1', min: 0 })),
      h('label', {}, 'Anverso', h('input', { name: 'anv' })),
      h('label', {}, 'Reverso', h('input', { name: 'rev' })),
      h('label', {}, 'Ano(s) — ex.: 1998-2004, 2010', h('input', { name: 'anos' })),
      h('label', {}, 'Acabamento das datas', h('select', { name: 'acab' }, Object.entries(Schema.ACABAMENTOS).map(([k, v]) => h('option', { value: k }, v)))),
      h('label', { class: 'largo' }, 'História / observações', h('textarea', { name: 'hist', rows: 3 })));
    const acabPorCat = { moeda_de_prova: 'prova', ensaio_monetario: 'ensaio', prova_de_material: 'prova_de_material' };
    const selCat = form.querySelector('[name=cat]'), selAcab = form.querySelector('[name=acab]');
    const sinc = () => { selAcab.value = acabPorCat[selCat.value] || 'circulacao'; };
    selCat.addEventListener('change', sinc); sinc();
    const r = await mensagem('Nova moeda no catálogo', form, [{ valor: 'nao', texto: 'Cancelar' }, { valor: 'sim', texto: 'Criar', classe: 'primario' }]);
    if (r !== 'sim') return;
    const v = (n) => form.querySelector('[name=' + n + ']').value.trim();
    if (!v('titulo') || !v('valor') || !v('metal')) return mensagem('Faltam dados', '<p>Preencha pelo menos título, valor e metal.</p>');
    const anos = expandirAnos(v('anos'));
    const nums = anos.map((a) => parseInt(a, 10)).filter(Number.isFinite);
    let id = slugify(v('titulo')); while (estado.tipos.some((x) => x.id === id)) id += '-' + Math.random().toString(36).slice(2, 5);
    const num = (x) => (x === '' ? null : Number(x));
    const tipoNovo = {
      id, titulo: v('titulo'), denominacoes: [v('valor')], categoria: v('cat'), familia: v('familia'), autoridade: '',
      origem: { pais: 'Brasil', casas_da_moeda: ['Casa da Moeda do Brasil'], estrangeira: false, base_hospedeira: null },
      periodo_emissao: { inicio: nums.length ? Math.min(...nums) : null, fim: nums.length ? Math.max(...nums) : null, texto: nums.length ? (Math.min(...nums) === Math.max(...nums) ? String(nums[0]) : Math.min(...nums) + '–' + Math.max(...nums)) : '' },
      situacao_legal: '',
      tecnico: { metal: v('metal'), teor: null, especificacoes_por_valor: [{ valor: v('valor'), peso_g: num(v('peso')), diametro_mm: num(v('diam')), observacao: '' }], borda: null, tecnica_fabrico: null, observacao: '' },
      anverso: v('anv'), reverso: v('rev'), historia: v('hist'),
      datas: anos.map((a) => Object.assign({ ano: /^\d{3,4}$/.test(a) ? parseInt(a, 10) : null, ano_texto: a, letra_monetaria: null, valores: [v('valor')], tiragem: Schema.FRASE_TIRAGEM, nota_historica: null, raridade: null }, v('acab') !== 'circulacao' ? { acabamento: v('acab') } : {})),
      variantes: [], referencias: [], confianca: 'media', notas_pesquisa: 'Cadastrada à mão no app.'
    };
    try {
      await Dados.salvarTipoEditado(v('per'), tipoNovo);
      estado.periodoAtual = v('per');
      await recarregar(); toast('Moeda criada.'); abrirTipo(id, 'album');
    } catch (e) { mensagem('Erro', e.validacao ? htmlValidacao(e.validacao) : '<p>' + esc(e.message) + '</p>'); }
  }

  function abaDatas(t) {
    const box = h('div', { class: 'aba' });
    if (!t.datas.length) { box.append(h('p', {}, 'Nenhuma data registrada.')); return box; }
    const tabela = h('table', { class: 'tabela datas' },
      h('thead', {}, h('tr', {}, ['Ano', 'Letra', 'Valores', 'Tiragem', 'Nota histórica', 'Raridade', 'Possuo', 'Fotos'].map((x) => h('th', {}, x)))));
    const tb = h('tbody');
    t.datas.forEach((d) => {
      const alvo = alvoData(t.id, d);
      const col = estado.colecao.get(alvo) || {};
      const nF = estado.fotosPorAlvo.get(alvo) || 0;
      tb.append(h('tr', { class: col.possuo ? 'possuo' : '' },
        h('td', { class: 'ano' }, d.ano_texto),
        h('td', {}, d.letra_monetaria || '—'),
        h('td', {}, (d.valores || []).join(', ') || '—'),
        h('td', { class: Number.isInteger(d.tiragem) ? 'num' : 'desc' }, fmtTiragem(d.tiragem)),
        h('td', {}, d.nota_historica || ''),
        h('td', {}, d.raridade || ''),
        h('td', {}, h('input', { type: 'checkbox', checked: !!col.possuo, 'aria-label': 'Possuo ' + d.ano_texto, onchange: (e) => marcarPossuo(alvo, e.target.checked, t) })),
        h('td', {}, h('button', { class: 'mini-btn', onclick: () => abrirFotosAlvo(t, alvo, 'Data ' + d.ano_texto + (d.letra_monetaria ? ' · ' + d.letra_monetaria : '')) }, nF ? '📷 ' + nF : '+ foto'))));
    });
    tabela.append(tb);
    box.append(tabela);
    return box;
  }

  async function abaVariantes(t) {
    const box = h('div', { class: 'aba' });
    if (!t.variantes.length) { box.append(h('p', {}, 'Nenhuma variante ou erro catalogado para este Tipo.')); return box; }
    for (const v of t.variantes) {
      const alvo = alvoVar(t.id, v);
      const col = estado.colecao.get(alvo) || {};
      box.append(h('article', { class: 'variante' },
        h('header', {},
          h('span', { class: 'et anom' }, Schema.ANOMALIAS[v.tipo_anomalia] || v.tipo_anomalia),
          v.confianca ? h('span', { class: 'et conf-et-' + v.confianca }, 'confiança ' + v.confianca) : null,
          h('h3', {}, v.titulo),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!col.possuo, onchange: (e) => marcarPossuo(alvo, e.target.checked, t) }), ' possuo')),
        h('p', {}, v.descricao_tecnica),
        h('dl', { class: 'defs compacto' },
          linhaDef('Anos', (v.anos || []).join(', ') || null),
          linhaDef('Raridade', v.raridade),
          linhaDef('Foto ideal', v.dica_foto)),
        await blocoFotos(alvo, null, ['anverso', 'reverso', 'detalhe'])));
    }
    return box;
  }

  async function abaColecao(t) {
    const col = estado.colecao.get(t.id) || {};
    const form = h('form', { class: 'aba colecao', onsubmit: async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      await salvarColecao(t.id, { possuo: f.get('possuo') === 'on', estado: f.get('estado'), notas: f.get('notas') });
      toast('Coleção atualizada.');
    } },
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'possuo', checked: !!col.possuo }), ' Possuo exemplar deste Tipo'),
      h('label', {}, 'Estado de conservação', h('select', { name: 'estado' }, ['', 'UTG', 'BC', 'MBC', 'SOB', 'FC', 'FDC'].map((x) => h('option', { value: x, selected: col.estado === x }, x || '—')))),
      h('label', {}, 'Minhas notas (procedência, preço, certificado…)', h('textarea', { name: 'notas', rows: 6 }, col.notas || '')),
      h('p', { class: 'nota' }, 'Estes dados ficam só no seu catálogo e nunca são alterados por importações. A marcação por data e por variante fica nas abas correspondentes.'),
      h('menu', {}, h('button', { class: 'primario', type: 'submit' }, 'Salvar')));
    return form;
  }

  function abaJSON(t) {
    const local = t._local; const limpo = tipoLimpo(t);
    const ta = h('textarea', { class: 'json', rows: 24, spellcheck: 'false' }, JSON.stringify(limpo, null, 2));
    const saida = h('div', { class: 'relatorio' });
    return h('div', { class: 'aba' },
      local ? h('p', { class: 'aviso' }, 'Editado localmente em ' + new Date(local.editado_em).toLocaleString('pt-BR') + '. Uma importação em modo "mesclar" pode atualizar campos preenchidos pelo pacote.') : null,
      h('p', { class: 'nota' }, 'Edite com cuidado: o Tipo é validado antes de salvar. Não altere o "id" (as fotos e a coleção estão presas a ele, às chaves das datas e aos ids das variantes).'),
      ta, saida,
      h('menu', {},
        h('button', { onclick: () => { navigator.clipboard && navigator.clipboard.writeText(ta.value); toast('JSON copiado.'); } }, 'Copiar'),
        h('button', { class: 'primario', onclick: async () => {
          let obj; try { obj = JSON.parse(ta.value); } catch (e) { saida.innerHTML = '<p class="erro">JSON inválido: ' + esc(e.message) + '</p>'; return; }
          if (obj.id !== t.id && !(await confirmar('Mudar o id?', 'O id mudou de "' + esc(t.id) + '" para "' + esc(obj.id) + '". Fotos e coleção do id antigo não serão levadas. Continuar?'))) return;
          try {
            await Dados.salvarTipoEditado(t.periodoId, obj);
            if (obj.id !== t.id) await DB.del('tipos', t.id);
            await recarregar(); toast('Tipo salvo.'); abrirTipo(obj.id);
          } catch (e) { saida.innerHTML = e.validacao ? htmlValidacao(e.validacao) : '<p class="erro">' + esc(e.message) + '</p>'; }
        } }, 'Validar e salvar')));
  }

  async function salvarColecao(alvo, dados) {
    const atual = estado.colecao.get(alvo) || { alvo };
    const novo = Object.assign({}, atual, dados, { alvo, atualizado_em: new Date().toISOString() });
    await DB.put('colecao', novo);
    estado.colecao.set(alvo, novo);
  }
  async function marcarPossuo(alvo, valor, t) {
    await salvarColecao(alvo, { possuo: valor });
    const card = document.querySelector('[data-tipo="' + CSS.escape(t.id) + '"]');
    if (card) card.replaceWith(cartao(t));
  }

  /* ---------- fotos ---------- */
  async function blocoFotos(alvo, titulo, lados) {
    const regs = await Imagens.listar(alvo);
    const box = h('section', { class: 'fotos' }, titulo ? h('h3', {}, titulo) : null);
    const linha = h('div', { class: 'slots' });
    lados.forEach((lado) => {
      const reg = regs.find((r) => r.lado === lado);
      const slot = h('div', { class: 'slot' + (reg ? ' cheio' : ''), title: reg ? 'Clique para ampliar' : 'Clique ou arraste uma foto aqui' },
        reg ? h('img', { src: Imagens.url(reg), alt: Imagens.LADOS[lado], onclick: () => verFoto(reg) }) : h('button', { class: 'vazio-slot', onclick: () => escolherFoto(alvo, lado) }, '+'),
        h('span', { class: 'rot', title: reg ? Imagens.textoCredito(reg) : null }, Imagens.LADOS[lado] + (reg && reg.credito ? (reg.credito.origem === 'colecao' ? ' · minha' : ' · ref.') : '')),
        reg ? h('div', { class: 'acoes-slot' },
          h('button', { title: 'Trocar', onclick: () => escolherFoto(alvo, lado) }, '↻'),
          h('button', { title: 'Remover', onclick: async () => { if (await confirmar('Remover foto', 'Remover a foto "' + Imagens.LADOS[lado] + '"?', 'Remover')) { await Imagens.remover(reg.id); await aposMudarFoto(); } } }, '🗑')) : null);
      slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('arrastando'); });
      slot.addEventListener('dragleave', () => slot.classList.remove('arrastando'));
      slot.addEventListener('drop', async (e) => {
        e.preventDefault(); slot.classList.remove('arrastando');
        const f = e.dataTransfer.files[0];
        if (f) await gravarFoto(alvo, lado, f);
      });
      linha.append(slot);
    });
    box.append(linha);
    return box;
  }

  function escolherFoto(alvo, lado) {
    const inp = $('#arq-foto');
    inp.value = '';
    inp.onchange = async () => { if (inp.files[0]) await gravarFoto(alvo, lado, inp.files[0]); };
    inp.click();
  }
  async function gravarFoto(alvo, lado, arquivo) {
    try { await Imagens.salvar(alvo, lado, arquivo); toast('Foto salva.'); await aposMudarFoto(); }
    catch (e) { mensagem('Erro na foto', '<p>' + esc(e.message) + '</p>'); }
  }
  async function aposMudarFoto() {
    estado.fotosPorAlvo = await Imagens.contagemPorAlvo();
    const sub = $('#dlg-msg').open && $('#dlg-msg').dataset.alvo;
    if (sub) await abrirFotosAlvo(estado.tipos.find((x) => x.id === estado.tipoAberto), sub, $('#msg-titulo').textContent, true);
    if (estado.tipoAberto) await renderTipo(estado.tipos.find((x) => x.id === estado.tipoAberto));
    renderGrade();
  }
  async function abrirFotosAlvo(t, alvo, titulo, soAtualizar) {
    const bloco = await blocoFotos(alvo, null, ['anverso', 'reverso', 'detalhe', 'borda']);
    const dlg = $('#dlg-msg');
    if (soAtualizar) { const c = $('#msg-corpo'); c.innerHTML = ''; c.append(bloco); return; }
    dlg.dataset.alvo = alvo;
    await mensagem(titulo, bloco, [{ valor: 'ok', texto: 'Fechar', classe: 'primario' }]);
    delete dlg.dataset.alvo;
  }
  function verFoto(reg) {
    $('#foto-grande').src = Imagens.url(reg);
    const cred = Imagens.textoCredito(reg);
    $('#foto-legenda').textContent = Imagens.LADOS[reg.lado] + ' — ' + (cred || reg.nome);
    $('#dlg-foto').showModal();
  }

  /* ---------- importação ---------- */
  let pacotesLidos = [];
  function abrirImportar() {
    pacotesLidos = [];
    $('#arq-importar').value = '';
    $('#importar-relatorio').innerHTML = '';
    $('#btn-confirmar-importar').disabled = true;
    $('#dlg-importar').showModal();
  }
  async function aoEscolherArquivos() {
    const rel = $('#importar-relatorio'); rel.innerHTML = '';
    pacotesLidos = [];
    for (const f of $('#arq-importar').files) {
      const bloco = h('div', { class: 'arq' }, h('h4', {}, f.name));
      try {
        const p = await Dados.lerArquivoJSON(f);
        const v = Schema.validarPacote(p);
        if (v.ok) {
          const existe = estado.periodos.some((x) => x.id === p.periodo.id);
          bloco.append(h('p', {}, `${p.periodo.nome} — ${p.tipos.length} tipo(s), ${p.tipos.reduce((a, t) => a + t.datas.length, 0)} data(s), ${p.tipos.reduce((a, t) => a + t.variantes.length, 0)} variante(s). ` + (existe ? 'Período já existe no catálogo.' : 'Período novo.')));
          pacotesLidos.push(p);
        }
        bloco.insertAdjacentHTML('beforeend', htmlValidacao(v));
      } catch (e) { bloco.append(h('p', { class: 'erro' }, e.message)); }
      rel.append(bloco);
    }
    $('#btn-confirmar-importar').disabled = pacotesLidos.length === 0;
  }
  async function confirmarImportar(e) {
    e.preventDefault();
    const modo = new FormData($('#form-importar')).get('modo');
    if (modo === 'substituir' && pacotesLidos.some((p) => estado.periodos.some((x) => x.id === p.periodo.id))) {
      if (!(await confirmar('Substituir período', 'Os Tipos dos períodos existentes serão trocados pelos do pacote (fotos e coleção são mantidas). Continuar?', 'Substituir'))) return;
    }
    const rel = $('#importar-relatorio'); rel.innerHTML = '';
    for (const p of pacotesLidos) {
      try {
        const r = await Dados.importarPacote(p, modo);
        rel.append(h('div', { class: 'arq ok' }, h('h4', {}, r.periodo),
          h('p', {}, `Modo ${r.modo}: ${r.tiposNovos} tipo(s) novo(s), ${r.tiposAlterados} alterado(s), ${r.tiposRemovidos} removido(s); ${r.datasNovas} data(s) nova(s), ${r.datasAlteradas} alterada(s); ${r.variantesNovas} variante(s) nova(s), ${r.variantesAlteradas} alterada(s).` +
            (r.fotosNovas || r.fotosTrocadas || r.fotosPreservadas ? ` Fotos: ${r.fotosNovas} nova(s), ${r.fotosTrocadas} atualizada(s), ${r.fotosPreservadas} preservada(s) (suas fotos não são trocadas)` + (r.possuoMarcados ? `; ${r.possuoMarcados} marcada(s) como "possuo"` : '') + '.' : ''))));
        estado.periodoAtual = p.periodo.id;
      } catch (err) { rel.append(h('div', { class: 'arq' }, h('p', { class: 'erro' }, err.message))); }
    }
    $('#btn-confirmar-importar').disabled = true;
    pacotesLidos = [];
    await recarregar();
    toast('Importação concluída.');
  }

  /* ---------- menu ---------- */
  function escolherArquivo() {
    return new Promise((res) => {
      const inp = $('#arq-generico'); inp.value = '';
      inp.onchange = () => res(inp.files[0] || null);
      inp.click();
    });
  }

  const MODELO_VAZIO = {
    formato: 'catalogo-numismatico-br/pacote-periodo', versao_schema: '1.0.0', versao_pacote: '0.0.1', gerado_em: '2026-12-06',
    periodo: { id: 'id-do-periodo', nome: 'Nome do período', inicio: 1900, fim: 1901, ordem: 99, descricao: '' },
    aviso_metodologico: '', fontes: [{ id: 'fonte-1', referencia: 'Referência bibliográfica', tipo: 'catalogo', url: null }],
    tipos: [{
      id: 'id-do-tipo', titulo: '', denominacoes: ['Valor'], categoria: 'moeda_nacional', familia: '', autoridade: '',
      origem: { pais: 'Brasil', casas_da_moeda: ['Casa da Moeda do Brasil'], estrangeira: false, base_hospedeira: null },
      periodo_emissao: { inicio: 1900, fim: 1901, texto: '1900–1901' }, situacao_legal: '',
      tecnico: { metal: '', teor: null, especificacoes_por_valor: [{ valor: 'Valor', peso_g: null, diametro_mm: null, observacao: '' }], borda: null, tecnica_fabrico: null, observacao: '' },
      anverso: '', reverso: '', historia: '',
      datas: [{ ano: 1900, ano_texto: '1900', letra_monetaria: null, valores: [], tiragem: 'Desconhecida / Não documentada', nota_historica: null, raridade: null }],
      variantes: [{ id: 'id-do-tipo-variante-1', tipo_anomalia: 'outro', titulo: '', descricao_tecnica: '', anos: [], raridade: null, dica_foto: null, confianca: 'media' }],
      referencias: ['fonte-1'], confianca: 'media', notas_pesquisa: ''
    }]
  };

  async function acaoMenu(acao) {
    $('#menu-mais').hidden = true; $('#btn-mais').setAttribute('aria-expanded', 'false');
    try {
      if (acao === 'validar') {
        const f = await escolherArquivo(); if (!f) return;
        const p = await Dados.lerArquivoJSON(f);
        await mensagem('Validação: ' + f.name, htmlValidacao(Schema.validarPacote(p)));
      } else if (acao === 'modelo') {
        Dados.baixarJSON(MODELO_VAZIO, 'modelo-pacote-periodo.json');
      } else if (acao === 'backup') {
        const b = await Dados.backupCompleto();
        Dados.baixarJSON(b, 'backup-catalogo-' + new Date().toISOString().slice(0, 10) + '.json');
        toast(`Backup gerado: ${b.tipos.length} tipos, ${b.imagens.length} fotos.`);
      } else if (acao === 'restaurar') {
        const f = await escolherArquivo(); if (!f) return;
        if (!(await confirmar('Restaurar backup', 'O catálogo atual (dados, coleção e fotos) será SUBSTITUÍDO pelo backup. Continuar?', 'Restaurar'))) return;
        const r = await Dados.restaurarBackup(await Dados.lerArquivoJSON(f));
        await recarregar(); toast(`Backup restaurado: ${r.tipos} tipos, ${r.imagens} fotos.`);
      } else if (acao === 'fabrica') {
        const r = await Seed.instalar('mesclar');
        await recarregar(); toast('Exemplos de fábrica mesclados (' + r.length + ' pacote(s)).');
      } else if (acao === 'historico') {
        const hs = (await DB.todos('historico')).reverse().slice(0, 100);
        await mensagem('Histórico', hs.length ? '<table class="tabela"><tbody>' + hs.map((x) => '<tr><td>' + esc(new Date(x.quando).toLocaleString('pt-BR')) + '</td><td>' + esc(x.acao) + '</td><td>' + esc(x.periodoId || '') + '</td><td>' + esc(x.resumo) + '</td></tr>').join('') + '</tbody></table>' : '<p>Sem registros.</p>');
      } else if (acao === 'remover-periodo') {
        const p = estado.periodos.find((x) => x.id === estado.periodoAtual);
        if (!p) return toast('Selecione um período na lateral.');
        if (!(await confirmar('Remover período', 'Remover "' + esc(p.nome) + '" e seus Tipos? As fotos e a coleção ficam guardadas e voltam a aparecer se o pacote for reimportado.', 'Remover'))) return;
        await Dados.removerPeriodo(p.id); await recarregar(); toast('Período removido.');
      } else if (acao === 'apagar') {
        if (!(await confirmar('Apagar tudo', 'Isto apaga TODOS os períodos, Tipos, fotos e dados de coleção. Faça um backup antes. Continuar?', 'Apagar tudo'))) return;
        await DB.apagarTudo(); await recarregar(); toast('Catálogo apagado.');
      }
    } catch (e) {
      mensagem('Erro', e.validacao ? htmlValidacao(e.validacao) : '<p>' + esc(e.message) + '</p>');
    }
  }

  async function exportarAtual() {
    const id = estado.periodoAtual && estado.periodoAtual !== '*' ? estado.periodoAtual : (estado.periodos[0] && estado.periodos[0].id);
    if (!id) return toast('Nada para exportar.');
    const p = await Dados.exportarPeriodo(id);
    Dados.baixarJSON(p, id + '.json');
  }

  /* ---------- inicialização ---------- */
  async function iniciar() {
    $('#btn-importar').addEventListener('click', abrirImportar);
    $('#arq-importar').addEventListener('change', aoEscolherArquivos);
    $('#btn-confirmar-importar').addEventListener('click', confirmarImportar);
    $('#btn-exportar').addEventListener('click', exportarAtual);
    $('#btn-ia').addEventListener('click', () => IA.abrir());
    $('#btn-nova-moeda').addEventListener('click', () => formNovoTipo());
    $('#btn-mais').addEventListener('click', (e) => {
      e.stopPropagation();
      const m = $('#menu-mais'); m.hidden = !m.hidden; e.currentTarget.setAttribute('aria-expanded', String(!m.hidden));
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) $('#menu-mais').hidden = true; });
    $$('#menu-mais [data-acao]').forEach((b) => b.addEventListener('click', () => acaoMenu(b.dataset.acao)));
    let t; $('#busca').addEventListener('input', () => { clearTimeout(t); t = setTimeout(renderGrade, 150); });
    ['#f-categoria', '#f-metal', '#f-origem', '#f-confianca', '#f-com-variantes', '#f-sem-foto', '#f-possuo'].forEach((s) => $(s).addEventListener('change', renderGrade));
    $('#btn-limpar-filtros').addEventListener('click', () => {
      ['#f-categoria', '#f-metal', '#f-origem', '#f-confianca'].forEach((s) => { $(s).value = ''; });
      ['#f-com-variantes', '#f-sem-foto', '#f-possuo'].forEach((s) => { $(s).checked = false; });
      $('#busca').value = ''; renderGrade();
    });
    $('#dlg-tipo').addEventListener('close', () => { estado.tipoAberto = null; });
    $('#dlg-foto').addEventListener('click', (e) => { if (e.target.id === 'dlg-foto') e.currentTarget.close(); });

    try {
      await DB.abrir();
      await Seed.instalarSeVazio();
      await recarregar();
    } catch (e) {
      mensagem('Erro ao abrir o banco local', '<p>' + esc(e.message) + '</p><p>Verifique se o navegador permite armazenamento local (IndexedDB) para arquivos abertos do disco.</p>');
    }
  }

  window.App = { recarregar, abrirTipo, estado, formNovoTipo };
  document.addEventListener('DOMContentLoaded', iniciar);
})();
