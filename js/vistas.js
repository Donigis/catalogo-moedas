/* vistas.js — vitrine (hero), "Minha coleção", Referência e Ferramentas. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = (n, d) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: d || 0, maximumFractionDigits: d == null ? 2 : d });

  function dialogo(id, titulo, html) {
    let d = $('#' + id);
    if (!d) { d = document.createElement('dialog'); d.id = id; d.className = 'dlg dlg-grande'; document.body.append(d); }
    d.innerHTML = '<header class="dlg-topo"><h2>' + esc(titulo) + '</h2><button class="fechar" aria-label="Fechar">×</button></header><div class="vista-corpo">' + html + '</div>';
    d.querySelector('.fechar').onclick = () => d.close();
    if (!d.open) d.showModal();
    return d;
  }

  /* ---------- vitrine ---------- */
  function hero() {
    const E = window.App && App.estado; const alvo = $('#hero'); if (!alvo || !E) return;
    const tipos = E.tipos, datas = tipos.reduce((n, t) => n + (t.datas || []).length, 0), vars = tipos.reduce((n, t) => n + (t.variantes || []).length, 0);
    const fotos = Array.from(E.fotosPorAlvo.values()).reduce((a, b) => a + b, 0);
    const possuo = Array.from(E.colecao.values()).filter((c) => c.possuo).length;
    const per = E.periodos;
    const a0 = per.length ? Math.min(...per.map((p) => p.inicio)) : 0, a1 = per.length ? Math.max(...per.map((p) => p.fim)) : 0;
    alvo.innerHTML = '<h2>Moedas do Brasil, de ' + (a0 || '1500') + ' até hoje</h2><p>Tipos, datas, variantes e erros, com confiança de cada registro à vista e suas fotos guardadas só no seu aparelho.</p>' +
      '<div class="stats">' + [[per.length, 'períodos'], [tipos.length, 'tipos'], [datas, 'datas'], [vars, 'variantes'], [fotos, 'fotos'], [possuo, 'na coleção']].map(([n, r]) => '<div class="stat"><b>' + fmt(n, 0) + '</b><span>' + r + '</span></div>').join('') + '</div>' +
      '<div class="linha-tempo">' + per.map((p) => '<button style="--peso:' + Math.max(1, Math.round((p.fim - p.inicio) / 8) + 2) + '" class="' + (E.periodoAtual === p.id ? 'ativo' : '') + '" data-p="' + esc(p.id) + '" title="' + esc(p.nome) + ' (' + p.inicio + '–' + p.fim + ')">' + p.inicio + '</button>').join('') + '</div>' +
      '<div class="atalhos"><button data-v="colecao">📊 Minha coleção</button><button data-v="ref">📚 Referência</button><button data-v="ferr">🧮 Ferramentas</button></div>';
    alvo.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { const li = Array.from(document.querySelectorAll('#lista-periodos button')).find((x) => x.title === (E.periodos.find((p) => p.id === b.dataset.p) || {}).nome); if (li) li.click(); });
    alvo.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => abrir(b.dataset.v));
  }

  /* ---------- minha coleção ---------- */
  function colecao() {
    const E = App.estado; const tipos = E.tipos; const col = E.colecao;
    const tem = (t) => (col.get(t.id) || {}).possuo || (t.datas || []).some((d) => (col.get(t.id + '#data:' + Schema.chaveData(d)) || {}).possuo) || (t.variantes || []).some((v) => (col.get(t.id + '#var:' + v.id) || {}).possuo);
    let nDatas = 0, nDatasTem = 0;
    tipos.forEach((t) => (t.datas || []).forEach((d) => { nDatas++; if ((col.get(t.id + '#data:' + Schema.chaveData(d)) || {}).possuo) nDatasTem++; }));
    const registros = Array.from(col.values()).filter((c) => c.possuo);
    const linhas = E.periodos.map((p) => {
      const ts = tipos.filter((t) => t.periodoId === p.id); const n = ts.filter(tem).length; const pc = ts.length ? Math.round(100 * n / ts.length) : 0;
      return '<div><b>' + esc(p.nome) + '</b> <span class="nota">' + n + ' de ' + ts.length + ' tipos (' + pc + '%)</span><div class="barra-prog"><i style="width:' + pc + '%"></i></div></div>';
    }).join('');
    dialogo('dlg-colecao', 'Minha coleção',
      '<div class="painel-col"><div class="stat"><b>' + registros.length + '</b><span>registros marcados</span></div><div class="stat"><b>' + tipos.filter(tem).length + '</b><span>tipos com algo</span></div><div class="stat"><b>' + nDatasTem + '/' + nDatas + '</b><span>datas catalogadas</span></div></div>' + linhas +
      '<p class="nota">A coleção é editada na ficha de cada Tipo (aba "Minha coleção"). Para levar ao celular, use 📱 Celular → Sincronizar.</p>');
  }

  /* ---------- referência ---------- */
  const GLOSSARIO = [
    ['Anverso', 'Face principal da moeda, em geral a que traz a efígie ou as armas da autoridade emissora.'],
    ['Reverso', 'Face oposta ao anverso, geralmente com o valor, as armas ou o motivo secundário.'],
    ['Campo', 'Área lisa da moeda, fora dos desenhos e das legendas.'],
    ['Legenda', 'Inscrição circular que acompanha o desenho (nome e título da autoridade, divisas).'],
    ['Exergo', 'Faixa inferior da moeda, separada por uma linha, onde costumam aparecer a data ou o valor.'],
    ['Orla / borda', 'Contorno da moeda; pode ser lisa, serrilhada ou ter inscrição.'],
    ['Cunho', 'Matriz de aço gravada em negativo que imprime o desenho no disco metálico.'],
    ['Disco (módulo)', 'Peça de metal ainda sem cunhagem; "módulo" é, na prática, o diâmetro da moeda.'],
    ['Tiragem', 'Quantidade cunhada. Neste catálogo é sempre um número inteiro ou "Desconhecida / Não documentada".'],
    ['Teor / título', 'Proporção de metal nobre na liga, em milésimos (ex.: 917‰) ou em quilates no ouro.'],
    ['Liga', 'Mistura de metais da moeda (ex.: cuproníquel = cobre + níquel).'],
    ['Recunho', 'Nova cunhagem sobre moeda já cunhada, deixando por vezes vestígios do desenho original.'],
    ['Contramarca / carimbo', 'Marca aplicada depois da cunhagem para revalidar ou alterar o valor da moeda.'],
    ['Mula (híbrida)', 'Moeda com anverso e reverso de cunhos que não deveriam ser usados juntos.'],
    ['Flor de cunho (FC)', 'Moeda sem circulação, com brilho de cunhagem e sem desgaste.'],
    ['Restrike / refabricação', 'Cunhagem posterior, com cunhos originais ou cópias, que não é emissão da época.'],
    ['Letra monetária', 'Letra que identifica a casa da moeda (por exemplo R = Rio de Janeiro, B = Bahia, P = Pernambuco).'],
    ['Cunhagem descentrada', 'Erro em que o desenho fica deslocado em relação ao disco.']
  ];
  const CONSERVACAO = [
    ['MC', 'Mal Conservada', 'Muito desgastada; desenho e legenda difíceis de identificar.', 'Poor / AG-G (aprox.)'],
    ['REG', 'Regular', 'Desgaste forte, mas o tipo e a data se identificam.', 'VG (aprox.)'],
    ['BC', 'Bem Conservada', 'Desgaste nítido nos relevos, detalhes principais legíveis.', 'F–VF (aprox.)'],
    ['MBC', 'Muito Bem Conservada', 'Desgaste leve nos pontos altos.', 'VF–XF (aprox.)'],
    ['SOB', 'Soberba', 'Vestígios mínimos de circulação; brilho de cunho parcial.', 'AU (aprox.)'],
    ['FC', 'Flor de Cunho', 'Sem desgaste de circulação; brilho original.', 'MS / UNC (aprox.)']
  ];
  const SISTEMAS = [
    ['Réis (mil-réis)', 'até 1942', 'Unidade da Colônia, do Reino Unido e do Império; 1.000 réis = 1 mil-réis.'],
    ['Cruzeiro', '1942', 'DL 4.791 (05/10/1942): 1 cruzeiro = 1.000 réis.'],
    ['Cruzeiro Novo', '1967', '1 cruzeiro novo = 1.000 cruzeiros.'],
    ['Cruzado', '1986', '1 cruzado = 1.000 cruzeiros (28/02/1986).'],
    ['Cruzado Novo', '1989', '1 cruzado novo = 1.000 cruzados.'],
    ['Cruzeiro', '1990', '1 cruzeiro = 1 cruzado novo (15/03/1990).'],
    ['Cruzeiro Real', '1993', '1 cruzeiro real = 1.000 cruzeiros (01/08/1993).'],
    ['Real', '1994', '1 real = 2.750 cruzeiros reais (01/07/1994).']
  ];
  function referencia(aba) {
    aba = aba || 'glossario';
    const tabs = [['glossario', 'Glossário'], ['conservacao', 'Conservação'], ['sistemas', 'Sistemas monetários']];
    let corpo = '';
    if (aba === 'glossario') corpo = '<dl class="glossario">' + GLOSSARIO.map(([t, d]) => '<dt>' + esc(t) + '</dt><dd>' + esc(d) + '</dd>').join('') + '</dl>';
    if (aba === 'conservacao') corpo = '<table class="tabela-ref"><thead><tr><th>Sigla</th><th>Grau</th><th>Descrição</th><th>Equivalência</th></tr></thead><tbody>' + CONSERVACAO.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table><p class="nota">As equivalências com a escala internacional são aproximadas e variam entre catálogos e certificadoras; use-as só como orientação.</p>';
    if (aba === 'sistemas') corpo = '<table class="tabela-ref"><thead><tr><th>Moeda</th><th>Desde</th><th>Conversão</th></tr></thead><tbody>' + SISTEMAS.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table><p class="nota">Datas conforme a legislação de cada plano; confirme no Banco Central do Brasil.</p>';
    const d = dialogo('dlg-ref', 'Referência numismática', '<div class="vista-abas">' + tabs.map(([k, v]) => '<button data-a="' + k + '" class="' + (k === aba ? 'ativo' : '') + '">' + v + '</button>').join('') + '</div>' + corpo);
    d.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => referencia(b.dataset.a));
  }

  /* ---------- ferramentas ---------- */
  function ferramentas() {
    const d = dialogo('dlg-ferr', 'Ferramentas',
      '<h3>Valor do metal (fusão)</h3><p class="nota">Preço do grama informado por você; nenhuma cotação é consultada.</p>' +
      '<div class="calc-grade"><label>Peso (g)<input id="k-peso" type="number" step="0.001" min="0"></label><label>Teor (‰)<input id="k-teor" type="number" step="1" min="0" max="1000" value="917"></label><label>Preço do metal puro (R$/g)<input id="k-preco" type="number" step="0.01" min="0"></label><label>Quantidade<input id="k-qtd" type="number" min="1" value="1"></label></div>' +
      '<div id="k-res" class="calc-res">Preencha peso e preço.</div>' +
      '<h3 style="margin-top:1.2rem">Conversor de réis → cruzeiro</h3><div class="calc-grade"><label>Valor em réis<input id="r-reis" type="number" min="0" step="1"></label></div><div id="r-res" class="calc-res">—</div>');
    const calc = () => { const p = +$('#k-peso').value, t = +$('#k-teor').value, c = +$('#k-preco').value, q = +$('#k-qtd').value || 1; $('#k-res').textContent = p && c ? 'Metal puro: ' + fmt(p * t / 1000 * q, 3) + ' g · valor de fusão: R$ ' + fmt(p * t / 1000 * c * q, 2) + '. Não inclui o valor numismático.' : 'Preencha peso e preço.'; };
    ['#k-peso', '#k-teor', '#k-preco', '#k-qtd'].forEach((s) => $(s).oninput = calc);
    $('#r-reis').oninput = () => { const v = +$('#r-reis').value; $('#r-res').textContent = v ? fmt(v, 0) + ' réis = ' + fmt(v / 1000, 3) + ' cruzeiro(s) de 1942 (1 cruzeiro = 1.000 réis).' : '—'; };
  }

  function abrir(v) { ({ colecao, ref: referencia, ferr: ferramentas })[v](); }

  document.addEventListener('catalogo:atualizado', hero);
  document.addEventListener('DOMContentLoaded', () => { const m = $('#menu-mais'); if (!m) return;
    [['colecao', '📊 Minha coleção'], ['ref', '📚 Referência numismática'], ['ferr', '🧮 Ferramentas']].forEach(([k, t]) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { m.hidden = true; abrir(k); }; m.prepend(b); }); });
  window.Vistas = { abrir, hero };
})();
