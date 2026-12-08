#!/usr/bin/env node
/* gerar-moderno.js — gera os pacotes de 1942 até hoje (dados/*.json) a partir das tabelas abaixo.
 *
 * Regra do catálogo: um Tipo = mesmo desenho + mesma liga + mesmo módulo.
 * Cada valor/desenho/liga tem a sua ficha, e cada ano é uma linha própria (com fotos próprias).
 * Provas, ensaios, espécimes e provas de material também têm ficha e lugar de foto próprios.
 *
 *  - Tiragem: só número quando a fonte publica; senão "Desconhecida / Não documentada".
 *  - Datas com "?" (ex.: '1996?') saem com confirmada:false — existência ainda não confirmada.
 *  - Fontes: Wikipédia (artigos de cada moeda, lidos em 12/2026) + legislação. Confira no Bentes/LMB.
 *
 * Uso: node ferramentas/gerar-moderno.js   (depois: npm run seed)
 */
const fs = require('fs');
const path = require('path');
const PASTA = path.join(__dirname, '..', 'dados');
const HOJE = '2026-12-08';
const VERSAO = '2026.12.08-1';
const DESC = 'Desconhecida / Não documentada';
const CMB = 'Casa da Moeda do Brasil — Rio de Janeiro';

const FONTES_BASE = [
  { id: 'bentes', referencia: 'BENTES, Rodrigo Maldonado. Moedas Brasileiras — Catálogo Bentes (edições sucessivas).', tipo: 'catalogo', url: null },
  { id: 'lmb', referencia: 'AMATO, Cláudio; NEVES, Irlei S.; SCHÜTZ, Júlio. Livro das Moedas do Brasil (LMB).', tipo: 'catalogo', url: null },
  { id: 'km', referencia: 'Standard Catalog of World Coins (Krause/KM) — Brasil.', tipo: 'catalogo', url: null },
  { id: 'bcb', referencia: 'Banco Central do Brasil — Cédulas e Moedas.', tipo: 'oficial', url: 'https://www.bcb.gov.br/cedulasemoedas' }
];

/* ---------- utilidades ---------- */
function faixa(a, b) { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; }
/** anos: [1994, '1995?', {ano, tiragem, nota, letra, acabamento, texto}] */
function datas(anos, valor, padrao) {
  return anos.map((x) => {
    const o = typeof x === 'object' ? x : { ano: x };
    let ano = o.ano, confirmada = o.confirmada;
    if (typeof ano === 'string' && ano.endsWith('?')) { ano = parseInt(ano, 10); confirmada = false; }
    const d = {
      ano: Number.isInteger(ano) ? ano : null,
      ano_texto: o.texto || String(ano),
      letra_monetaria: o.letra || null,
      valores: [valor],
      tiragem: Number.isInteger(o.tiragem) ? o.tiragem : DESC,
      nota_historica: o.nota || null,
      raridade: o.raridade || null
    };
    const acab = o.acabamento || (padrao && padrao.acabamento);
    if (acab) d.acabamento = acab;
    if (confirmada === false || (padrao && padrao.confirmada === false && confirmada !== true)) d.confirmada = false;
    return d;
  });
}

function tipo(o) {
  const anosNum = o.anos.map((x) => (typeof x === 'object' ? parseInt(x.ano, 10) : parseInt(x, 10))).filter(Number.isFinite);
  const ini = o.inicio ?? Math.min(...anosNum), fim = o.fim === undefined ? Math.max(...anosNum) : o.fim;
  const t = {
    id: o.id,
    titulo: o.titulo,
    denominacoes: [o.valor],
    categoria: o.categoria || 'moeda_nacional',
    familia: o.familia,
    autoridade: o.autoridade || null,
    origem: { pais: 'Brasil', casas_da_moeda: o.casas || [CMB], estrangeira: false, base_hospedeira: null },
    periodo_emissao: { inicio: ini, fim, texto: o.texto_periodo || (fim === null ? ini + '–atual' : ini === fim ? String(ini) : ini + '–' + fim) },
    situacao_legal: o.situacao || '',
    tecnico: {
      metal: o.metal,
      teor: o.teor || null,
      especificacoes_por_valor: [{ valor: o.valor, peso_g: o.peso ?? null, diametro_mm: o.diam ?? null, observacao: o.espessura ? 'Espessura ' + String(o.espessura).replace('.', ',') + ' mm' : '' }],
      borda: o.borda || null,
      tecnica_fabrico: 'Cunhagem industrial (prensa automática)',
      observacao: o.obs_tecnica || ''
    },
    anverso: o.anverso || '',
    reverso: o.reverso || '',
    historia: o.historia || '',
    datas: datas(o.anos, o.valor, o.padrao),
    variantes: o.variantes || [],
    referencias: o.refs || ['wiki', 'bentes', 'lmb'],
    confianca: o.confianca || 'media',
    notas_pesquisa: o.notas || ''
  };
  return t;
}

function pacote(periodo, aviso, fontesExtras, tipos, obsoletos) {
  return {
    formato: 'catalogo-numismatico-br/pacote-periodo',
    versao_schema: '1.3.0',
    versao_pacote: VERSAO,
    gerado_em: HOJE,
    periodo,
    aviso_metodologico: aviso,
    fontes: FONTES_BASE.concat(fontesExtras),
    tipos_obsoletos: obsoletos,
    tipos
  };
}

const NOTA_FAIXA = 'Os anos intermediários marcados "a confirmar" vêm de uma faixa publicada; confira cada data no Bentes/LMB.';

/* =====================================================================
 * REAL (1994–atual)
 * ===================================================================== */
function real() {
  const F1 = 'Real — 1ª família (1994)';
  const F2 = 'Real — 2ª família (1998)';
  const COM = 'Real — comemorativas de circulação';
  const PROVA = 'Real — comemorativas de coleção (prata/ouro)';
  const aut = 'Banco Central do Brasil (Nova República)';
  const anv1 = 'Efígie da República com louros e a palavra BRASIL.';
  const T = [];
  const sim = (a, b) => faixa(a, b).map((y, i) => (i === 0 ? y : y + '?'));

  // 1ª família — aço inoxidável
  T.push(tipo({ id: 'rl1-1-centavo', titulo: '1 centavo — 1ª família (aço inox)', valor: '1 centavo', familia: F1, autoridade: aut, metal: 'Aço inoxidável', peso: 2.96, diam: 20, espessura: 1.2, borda: 'Lisa', anverso: anv1, reverso: 'Valor, "centavo", ano e ramos de louro.', anos: [1994, '1995?', '1996?', '1997?'], historia: 'Primeira família do Plano Real (01/07/1994). Emitida até 1997.', notas: NOTA_FAIXA }));
  T.push(tipo({ id: 'rl1-5-centavos', titulo: '5 centavos — 1ª família (aço inox)', valor: '5 centavos', familia: F1, autoridade: aut, metal: 'Aço inoxidável', peso: 3.27, diam: 21, espessura: 1.2, borda: 'Lisa', anverso: anv1, reverso: 'Valor, "centavos", ano e ramos de louro.', anos: [1994, '1995?', '1996?', '1997?'], notas: NOTA_FAIXA }));
  T.push(tipo({ id: 'rl1-10-centavos', titulo: '10 centavos — 1ª família (aço inox)', valor: '10 centavos', familia: F1, autoridade: aut, metal: 'Aço inoxidável', peso: 3.59, diam: 22, espessura: 1.2, borda: 'Lisa', anverso: anv1, reverso: 'Valor, "centavos", ano e ramos de louro.', anos: [1994, '1995?', '1996?', '1997?'], notas: NOTA_FAIXA }));
  T.push(tipo({ id: 'rl1-25-centavos', titulo: '25 centavos — 1ª família (aço inox, campo heptagonal)', valor: '25 centavos', familia: F1, autoridade: aut, metal: 'Aço inoxidável', peso: 4.78, diam: 23.5, espessura: 1.4, borda: 'Lisa', anverso: 'Efígie da República ao centro, campo heptagonal, BRASIL e ano.', reverso: 'Linhas onduladas, valor e "centavos".', anos: [1994, 1995], historia: 'Cunhada somente no biênio 1994–1995.' }));
  T.push(tipo({ id: 'rl1-50-centavos', titulo: '50 centavos — 1ª família (aço inox)', valor: '50 centavos', familia: F1, autoridade: aut, metal: 'Aço inoxidável', peso: 3.92, diam: 23, espessura: 1.2, borda: 'Lisa', anverso: anv1, reverso: 'Valor, "centavos", ano e ramos de louro.', anos: [{ ano: 1994, tiragem: 421898000 }, { ano: 1995, tiragem: 60000000 }], historia: 'Cunhada só em 1994 e 1995.' }));
  T.push(tipo({ id: 'rl1-1-real', titulo: '1 real — 1ª família (aço inox)', valor: '1 real', familia: F1, autoridade: aut, metal: 'Aço inoxidável', peso: 4.27, diam: 24, espessura: 1.2, borda: 'Lisa', anverso: anv1, reverso: 'Valor, "real", ano e ramos de louro.', anos: [{ ano: 1994, tiragem: 215000000 }], historia: 'Cunhada somente com data 1994. Recolhida da circulação em 23/12/2003 por causa de falsificações.', situacao: 'Sem curso legal desde 23/12/2003.' }));
  T.push(tipo({ id: 'rl1-10-centavos-fao', titulo: '10 centavos — 50 anos da FAO (1995)', valor: '10 centavos', categoria: 'moeda_comemorativa', familia: COM, autoridade: aut, metal: 'Aço inoxidável', anos: [{ ano: 1995, tiragem: 1000000 }], anverso: 'Comemorativa dos 50 anos da FAO.', reverso: 'Valor e ano.', notas: 'Peso e diâmetro presumidos iguais aos da 1ª família; conferir.' }));
  T.push(tipo({ id: 'rl1-25-centavos-fao', titulo: '25 centavos — 50 anos da FAO (1995)', valor: '25 centavos', categoria: 'moeda_comemorativa', familia: COM, autoridade: aut, metal: 'Aço inoxidável', anos: [{ ano: 1995, tiragem: 1000000 }], anverso: 'Comemorativa dos 50 anos da FAO.', reverso: 'Valor e ano.', notas: 'Peso e diâmetro presumidos iguais aos da 1ª família; conferir.' }));

  // 2ª família
  const rev2 = (v) => 'Valor, "' + v + '", ano e faixa com o Cruzeiro do Sul.';
  T.push(tipo({ id: 'rl2-1-centavo', titulo: '1 centavo — Pedro Álvares Cabral', valor: '1 centavo', familia: F2, autoridade: aut, metal: 'Aço revestido de cobre', peso: 2.43, diam: 17, espessura: 1.65, borda: 'Lisa', anverso: 'Pedro Álvares Cabral e caravela; BRASIL · CABRAL.', reverso: rev2('centavo'), anos: faixa(1998, 2004), fim: 2004, historia: 'Produção encerrada em dezembro de 2004; continua com curso legal.', situacao: 'Inativa, com curso legal.' }));
  T.push(tipo({ id: 'rl2-5-centavos', titulo: '5 centavos — Tiradentes', valor: '5 centavos', familia: F2, autoridade: aut, metal: 'Aço revestido de cobre', peso: 4.10, diam: 22, espessura: 1.65, borda: 'Lisa', anverso: 'Tiradentes e o triângulo da Inconfidência com pomba; BRASIL · TIRADENTES.', reverso: rev2('centavos'), anos: sim(1998, 2024), fim: null, notas: 'Emissão contínua; os anos sem tiragem publicada estão "a confirmar".' }));
  T.push(tipo({ id: 'rl2-10-centavos', titulo: '10 centavos — D. Pedro I', valor: '10 centavos', familia: F2, autoridade: aut, metal: 'Aço revestido de bronze', peso: 4.80, diam: 20, espessura: 2.23, borda: 'Serrilhada', anverso: 'Efígie de D. Pedro I e cena da Independência; BRASIL · PEDRO I.', reverso: rev2('centavos'), anos: sim(1998, 2024), fim: null, notas: 'Novos lotes saem todo ano, mas a tiragem por ano não foi publicada na fonte consultada.' }));
  T.push(tipo({ id: 'rl2-25-centavos', titulo: '25 centavos — Marechal Deodoro', valor: '25 centavos', familia: F2, autoridade: aut, metal: 'Aço revestido de bronze', peso: 7.55, diam: 25, espessura: 2.25, borda: 'Serrilhada', anverso: 'Efígie do Marechal Deodoro da Fonseca e Armas Nacionais; BRASIL · DEODORO.', reverso: rev2('centavos'), anos: sim(1998, 2024), fim: null }));
  T.push(tipo({ id: 'rl2-50-centavos-cuproniquel', titulo: '50 centavos — Barão do Rio Branco (cuproníquel)', valor: '50 centavos', familia: F2, autoridade: aut, metal: 'Cuproníquel', peso: 9.25, diam: 23, espessura: 2.85, borda: 'Com inscrição BRASIL * ORDEM E PROGRESSO', anverso: 'Efígie do Barão do Rio Branco; BRASIL · RIO BRANCO.', reverso: rev2('centavos'), anos: [{ ano: 1998, tiragem: 24900000 }, { ano: 2000, tiragem: 14912000 }, { ano: 2001, tiragem: 14735000 }], historia: 'Não houve cunhagem com data 1999. Em 2002 a liga passou a aço inoxidável (ficha própria).' }));
  T.push(tipo({ id: 'rl2-50-centavos-inox', titulo: '50 centavos — Barão do Rio Branco (aço inox)', valor: '50 centavos', familia: F2, autoridade: aut, metal: 'Aço inoxidável', peso: 7.81, diam: 23, espessura: 2.85, borda: 'Com inscrição BRASIL * ORDEM E PROGRESSO', anverso: 'Efígie do Barão do Rio Branco; BRASIL · RIO BRANCO.', reverso: rev2('centavos'), fim: null,
    anos: [{ ano: 2002, tiragem: 189952000 }, { ano: 2003, tiragem: 143696000 }, { ano: 2005, tiragem: 122416000 }, { ano: 2006, tiragem: 39984000 }, { ano: 2007, tiragem: 130032000 }, { ano: 2008, tiragem: 290080000 }, { ano: 2009, tiragem: 300048000 }, { ano: 2010, tiragem: 170016000 }, { ano: 2011, tiragem: 116928000 }, { ano: 2012, tiragem: 100016000 }, { ano: 2013, tiragem: 350000000 }, { ano: 2014, tiragem: 56112000 }, { ano: 2015, tiragem: 69167000 }, { ano: 2016, tiragem: 180096000 }, { ano: 2017, tiragem: 110880000 }, { ano: 2018, tiragem: 106960000 }, { ano: 2019, tiragem: 137536000 }, { ano: 2019, texto: '2019', letra: 'A', tiragem: 47264000, nota: 'Lote cunhado na Holanda (Royal Dutch Mint).' }, { ano: 2020, tiragem: 134512000 }, '2021?', '2022?', '2023?', '2024?'],
    historia: 'Não houve cunhagem com data 2004.', notas: 'Tiragens até 2020 conforme a fonte; 2021 em diante a confirmar.' }));
  T.push(tipo({ id: 'rl2-1-real-cuproniquel', titulo: '1 real — Efígie da República (núcleo cuproníquel, anel alpaca)', valor: '1 real', familia: F2, autoridade: aut, metal: 'Bimetálica: núcleo de cuproníquel, anel de alpaca', peso: 7.84, diam: 27, espessura: 1.95, borda: 'Serrilha intermitente', anverso: 'Efígie da República avançando do núcleo para o anel; grafismos marajoaras e BRASIL no anel.', reverso: 'Grafismos marajoaras no anel; esfera com a faixa do Cruzeiro do Sul no núcleo; valor e ano.', anos: [{ ano: 1998, tiragem: 18000000 }, { ano: 1999, tiragem: 3840000 }], historia: 'Não houve cunhagem em 2000 e 2001 (custo). Em 2002 mudou a liga (ficha própria).' }));
  T.push(tipo({ id: 'rl2-1-real-inox', titulo: '1 real — Efígie da República (núcleo inox, anel aço bronzeado)', valor: '1 real', familia: F2, autoridade: aut, metal: 'Bimetálica: núcleo de aço inoxidável, anel de aço revestido de bronze', peso: 7.0, diam: 27, espessura: 1.95, borda: 'Serrilha intermitente', anverso: 'Efígie da República; grafismos marajoaras e BRASIL no anel.', reverso: 'Esfera com a faixa do Cruzeiro do Sul, valor e ano.', fim: null,
    anos: [{ ano: 2002, tiragem: 54192000 }, { ano: 2003, tiragem: 100000000 }, { ano: 2004, tiragem: 150016000 }, { ano: 2005, tiragem: 43776000 }, { ano: 2006, tiragem: 179968000 }, { ano: 2007, tiragem: 275712000 }, { ano: 2008, tiragem: 664833000 }, { ano: 2009, tiragem: 510080000 }, { ano: 2010, tiragem: 220032000 }, { ano: 2011, tiragem: 140032000 }, { ano: 2012, tiragem: 145589000 }, { ano: 2013, tiragem: 404736000 }, { ano: 2014, tiragem: 11904000 }, { ano: 2016, tiragem: 25088000 }, { ano: 2017, tiragem: 180352000 }, { ano: 2018, tiragem: 151552000 }, { ano: 2019, tiragem: 232664000 }, { ano: 2020, tiragem: 161280000 }, { ano: 2021, tiragem: 63744000 }, { ano: 2022, tiragem: 155200000 }, { ano: 2023, tiragem: 144256000 }, { ano: 2024, tiragem: 137216000 }],
    historia: 'Não houve cunhagem com data 2015.', notas: 'Peso de 7,00 g: a fonte imprime "7,00 mm" (erro de unidade); conferir.' }));

  // Comemorativas de 1 real (circulação)
  const c1 = (id, ano, titulo, anverso, tiragem, extra) => T.push(tipo(Object.assign({ id, titulo: '1 real — ' + titulo + ' (' + ano + ')', valor: '1 real', categoria: 'moeda_comemorativa', familia: COM, autoridade: aut,
    metal: ano < 2002 ? 'Bimetálica: núcleo de cuproníquel, anel de alpaca' : 'Bimetálica: núcleo de aço inoxidável, anel de aço revestido de bronze', diam: 27, borda: 'Serrilha intermitente',
    anverso, reverso: 'Reverso comum do 1 real da 2ª família (valor e ano).', anos: [{ ano, tiragem }] }, extra || {})));
  c1('rl-com-1998-direitos-humanos', 1998, '50 anos da Declaração Universal dos Direitos Humanos', 'Logotipo com figura humana e globo.', null, { notas: 'A fonte cita "edição limitada de 600 mil" em um artigo e "circulação comum" em outro; tiragem não fixada aqui.' });
  c1('rl-com-2002-jk', 2002, 'Centenário de Juscelino Kubitschek', 'Efígie de JK e colunas do Palácio da Alvorada.', 50000000);
  c1('rl-com-2005-bc-40', 2005, '40 anos do Banco Central', 'Logotipo do BC e edifício-sede em Brasília.', 40000000);
  c1('rl-com-2012-bandeira', 2012, 'Entrega da Bandeira Olímpica', 'Bandeira olímpica e logotipo Rio 2016.', null, { notas: 'Fonte: "mais de 2 milhões" (não exato).' });
  const rio = [
    [2014, 'atletismo', 'Atletismo'], [2014, 'natacao', 'Natação'], [2014, 'golfe', 'Golfe'], [2014, 'paratriatlo', 'Paratriatlo'],
    [2015, 'basquetebol', 'Basquetebol'], [2015, 'vela', 'Vela'], [2015, 'rugbi', 'Rúgbi'], [2015, 'paracanoagem', 'Paracanoagem'],
    [2015, 'futebol', 'Futebol'], [2015, 'voleibol', 'Voleibol'], [2015, 'atletismo-paralimpico', 'Atletismo paralímpico'], [2015, 'judo', 'Judô'],
    [2016, 'boxe', 'Boxe'], [2016, 'natacao-paralimpica', 'Natação paralímpica'], [2016, 'mascote-vinicius', 'Mascote Vinicius (olímpico)'], [2016, 'mascote-tom', 'Mascote Tom (paralímpico)']
  ];
  rio.forEach(([ano, slug, nome]) => c1('rl-com-rio2016-' + slug, ano, 'Rio 2016: ' + nome, 'Rio 2016 — ' + nome + '.', null, { familia: 'Real — série Rio 2016 (16 moedas)', notas: 'Tiragem máxima autorizada de 20 milhões por modelo; tiragem efetiva não publicada na fonte.' }));
  c1('rl-com-2015-bc-50', 2015, '50 anos do Banco Central', 'Fachada do edifício-sede do BC e "50 Anos".', 50000000);
  c1('rl-com-2019-real-25', 2019, '25 anos do Real (beija-flor)', 'Beija-flor alimentando os filhotes.', 25000000);
  c1('rl-com-2024-real-30', 2024, '30 anos do Real', 'Efígie da República, linhas diagonais e "R$".', 45000000);
  c1('rl-com-2025-bc-60', 2025, '60 anos do Banco Central', 'Selo "60" e logotipo do BC.', 23168000);

  // Comemorativas de coleção (prova) 1994–2002
  const p = (id, ano, valor, metal, tema) => T.push(tipo({ id, titulo: valor + ' — ' + tema + ' (' + ano + ')', valor, categoria: 'moeda_comemorativa', familia: PROVA, autoridade: aut, metal,
    anverso: tema + '.', reverso: 'Valor e ano.', anos: [{ ano, acabamento: 'prova' }], situacao: 'Não circulante (coleção).', confianca: /a confirmar/.test(metal) ? 'baixa' : 'media' }));
  p('rl-prova-1994-cmb-300-2-reais', 1994, '2 reais', 'Prata 925', '300 anos da Casa da Moeda do Brasil');
  p('rl-prova-1994-tetra-4-reais', 1994, '4 reais', 'Prata 925', 'Tetracampeonato mundial de futebol');
  p('rl-prova-1994-tetra-20-reais', 1994, '20 reais', 'Ouro 900', 'Tetracampeonato mundial de futebol');
  p('rl-prova-1995-bc-30-3-reais', 1995, '3 reais', 'Prata 925', '30 anos do Banco Central');
  p('rl-prova-1995-senna-2-reais', 1995, '2 reais', 'Prata (a confirmar)', 'Ayrton Senna');
  p('rl-prova-1995-senna-20-reais', 1995, '20 reais', 'Ouro (a confirmar)', 'Ayrton Senna');
  p('rl-prova-1997-bh-3-reais', 1997, '3 reais', 'Prata 925', 'Centenário de Belo Horizonte');
  p('rl-prova-2000-descobrimento-5-reais', 2000, '5 reais', 'Prata 999', '500 anos do Descobrimento');
  p('rl-prova-2000-descobrimento-20-reais', 2000, '20 reais', 'Ouro 900', '500 anos do Descobrimento');
  p('rl-prova-2002-jk-2-reais', 2002, '2 reais', 'Prata (a confirmar)', 'Centenário de JK');
  p('rl-prova-2002-jk-20-reais', 2002, '20 reais', 'Ouro (a confirmar)', 'Centenário de JK');
  p('rl-prova-2002-penta-5-reais', 2002, '5 reais', 'Prata (a confirmar)', 'Pentacampeonato mundial de futebol');
  p('rl-prova-2002-penta-20-reais', 2002, '20 reais', 'Ouro (a confirmar)', 'Pentacampeonato mundial de futebol');

  return pacote(
    { id: 'real-1994-atual', nome: 'Real (1994–atual)', inicio: 1994, fim: 2026, ordem: 9, descricao: 'O real, moeda atual, criada pelo Plano Real (01/07/1994; 1 real = 2.750 cruzeiros reais). Duas famílias de circulação (1994 e 1998), comemorativas de circulação e de coleção.' },
    'Especificações e tiragens conforme os artigos da Wikipédia de cada moeda (lidos em 12/2026). Tiragem por ano publicada só para 50 centavos e 1 real; as demais ficam "Desconhecida". Datas "a confirmar" vêm de faixas. Comemorativas de coleção de 2003 em diante ainda não catalogadas.',
    [{ id: 'wiki', referencia: 'Wikipédia: artigos "Real (moeda brasileira)" e "Moeda de um centavo/cinco/dez/vinte e cinco/cinquenta centavos do real", "Moeda de um real".', tipo: 'enciclopedia', url: 'https://pt.wikipedia.org/wiki/Real_(moeda_brasileira)' }],
    T, ['rl-real-1994']);
}

/* =====================================================================
 * CRUZEIRO REAL e CRUZEIRO (1990–1994)
 * ===================================================================== */
function cruzeiro90() {
  const T = [];
  const aut = 'Banco Central do Brasil (Nova República)';
  const F1 = 'Cruzeiro (1990) — 1ª família: trabalhadores';
  const F2 = 'Cruzeiro (1992) — 2ª família: fauna ameaçada';
  const F3 = 'Cruzeiro Real (1993–1994) — fauna';
  const inox = 'Aço inoxidável';
  const rev = 'Valor, BRASIL e ano.';
  const nota = 'Peso e diâmetro não publicados na fonte consultada.';
  T.push(tipo({ id: 'cr90-1-cruzeiro', titulo: '1 cruzeiro — Cruzeiro do Sul / losango da bandeira (1990)', valor: '1 cruzeiro', familia: F1, autoridade: aut, metal: inox, anverso: 'Trecho do losango da Bandeira com a constelação do Cruzeiro do Sul.', reverso: rev, anos: [1990], notas: nota }));
  T.push(tipo({ id: 'cr90-5-cruzeiros', titulo: '5 cruzeiros — Salineiro', valor: '5 cruzeiros', familia: F1, autoridade: aut, metal: inox, anverso: 'Trabalhador de salina (salineiro).', reverso: rev, anos: [1990, '1991?', 1992], notas: nota + ' ' + NOTA_FAIXA }));
  T.push(tipo({ id: 'cr90-10-cruzeiros', titulo: '10 cruzeiros — Seringueiro', valor: '10 cruzeiros', familia: F1, autoridade: aut, metal: inox, anverso: 'Seringueiro.', reverso: rev, anos: ['1990?', '1991?', '1992?'], confianca: 'baixa', notas: 'Anos não informados na fonte. ' + nota }));
  T.push(tipo({ id: 'cr90-50-cruzeiros', titulo: '50 cruzeiros — Baiana (vendedora de feira)', valor: '50 cruzeiros', familia: F1, autoridade: aut, metal: inox, anverso: 'Baiana vendendo em feira livre.', reverso: rev, anos: ['1990?', 1991, '1992?'], confianca: 'baixa', notas: 'Fonte só mostra 1991. ' + nota }));
  T.push(tipo({ id: 'cr90-100-cruzeiros', titulo: '100 cruzeiros — Peixe-boi', valor: '100 cruzeiros', familia: F2, autoridade: aut, metal: inox + ' (a confirmar)', anverso: 'Peixe-boi.', reverso: rev, anos: [1992, 1993], notas: nota }));
  T.push(tipo({ id: 'cr90-500-cruzeiros', titulo: '500 cruzeiros — Tartaruga-marinha', valor: '500 cruzeiros', familia: F2, autoridade: aut, metal: inox + ' (a confirmar)', anverso: 'Tartaruga-marinha.', reverso: rev, anos: [1992, '1993?'], notas: nota }));
  T.push(tipo({ id: 'cr90-1000-cruzeiros', titulo: '1.000 cruzeiros — Acará (peixe-anjo)', valor: '1.000 cruzeiros', familia: F2, autoridade: aut, metal: inox + ' (a confirmar)', anverso: 'Acará (peixe-anjo).', reverso: rev, anos: [1992, 1993], historia: 'Lançada no fim de 1992.', notas: nota }));
  T.push(tipo({ id: 'cr90-5000-cruzeiros-tiradentes', titulo: '5.000 cruzeiros — Bicentenário da morte de Tiradentes (1992)', valor: '5.000 cruzeiros', categoria: 'moeda_comemorativa', familia: 'Cruzeiro (1990–1993) — comemorativas', autoridade: aut, metal: 'A confirmar', anverso: 'Busto de Tiradentes; LIBERDADE · CIDADANIA · TIRADENTES.', reverso: rev, anos: [1992], historia: 'Comemorativa de circulação comum: 200 anos da morte de Tiradentes (1792–1992).', notas: nota }));
  T.push(tipo({ id: 'cr90-500-cruzeiros-americas', titulo: '500 cruzeiros prata — 500 anos do Descobrimento da América', valor: '500 cruzeiros', categoria: 'moeda_comemorativa', familia: 'Cruzeiro (1990–1993) — coleção (prata)', autoridade: aut, metal: 'Prata', anverso: '500 anos do Descobrimento da América (1492–1992).', reverso: rev, anos: [{ ano: 1991, acabamento: 'prova', nota: 'As tabelas da fonte dão 1991; o texto diz 1992.' }], situacao: 'Não circulante.' }));
  T.push(tipo({ id: 'cr90-2000-cruzeiros-eco92', titulo: '2.000 cruzeiros prata — Eco-92', valor: '2.000 cruzeiros', categoria: 'moeda_comemorativa', familia: 'Cruzeiro (1990–1993) — coleção (prata)', autoridade: aut, metal: 'Prata', anverso: 'Conferência da ONU sobre Meio Ambiente (Rio de Janeiro, 1992).', reverso: rev, anos: [{ ano: 1992, acabamento: 'prova' }], situacao: 'Não circulante.' }));
  // Cruzeiro Real
  T.push(tipo({ id: 'crr-5-cruzeiros-reais', titulo: '5 cruzeiros reais — Araras', valor: '5 cruzeiros reais', familia: F3, autoridade: aut, metal: inox, anverso: 'Araras.', reverso: rev, anos: [1993, '1994?'], notas: nota }));
  T.push(tipo({ id: 'crr-10-cruzeiros-reais', titulo: '10 cruzeiros reais — Tamanduá-bandeira', valor: '10 cruzeiros reais', familia: F3, autoridade: aut, metal: inox, anverso: 'Tamanduá-bandeira.', reverso: rev, anos: ['1993?', 1994], notas: nota }));
  T.push(tipo({ id: 'crr-50-cruzeiros-reais', titulo: '50 cruzeiros reais — Onças-pintadas', valor: '50 cruzeiros reais', familia: F3, autoridade: aut, metal: inox, anverso: 'Onças-pintadas.', reverso: rev, anos: ['1993?', 1994], notas: nota }));
  T.push(tipo({ id: 'crr-100-cruzeiros-reais', titulo: '100 cruzeiros reais — Lobo-guará', valor: '100 cruzeiros reais', familia: F3, autoridade: aut, metal: inox, anverso: 'Lobo-guará.', reverso: rev, anos: ['1993?', 1994], notas: nota }));
  return pacote(
    { id: 'cruzeiro-1990-1994', nome: 'Cruzeiro (1990) e Cruzeiro Real (1993–1994)', inicio: 1990, fim: 1994, ordem: 8, descricao: 'Cruzeiro do Plano Collor (16/03/1990; 1 cruzeiro = 1 cruzado novo) e Cruzeiro Real (01/08/1993; 1 CR$ = 1.000 Cr$), até o Real.' },
    'Desenhos e anos conforme a Wikipédia; pesos e diâmetros não publicados ali. Há conflito entre fontes sobre qual face traz o animal (anverso/reverso).',
    [{ id: 'wiki', referencia: 'Wikipédia: "Cruzeiro (1990–1993)" e "Cruzeiro real".', tipo: 'enciclopedia', url: 'https://pt.wikipedia.org/wiki/Cruzeiro_(1990%E2%80%931993)' }],
    T, ['cz2-1990']);
}

/* =====================================================================
 * CRUZADO e CRUZADO NOVO (1986–1990)
 * ===================================================================== */
function cruzado() {
  const T = [];
  const aut = 'Banco Central do Brasil (Nova República)';
  const F = 'Cruzado (1986) — aço inox';
  const an = 'BRASIL, valor e ano.', rv = 'Armas Nacionais.';
  const c = (id, valor, peso, diam, anos, extra) => T.push(tipo(Object.assign({ id, titulo: valor + ' — Cruzado', valor, familia: F, autoridade: aut, metal: 'Aço inoxidável', peso, diam, borda: 'Lisa', anverso: an, reverso: rv, anos }, extra || {})));
  c('cz86-1-centavo', '1 centavo', 1.60, 15, [1986]);
  c('cz86-5-centavos', '5 centavos', 1.81, 16, [1986, 1987, 1988], { notas: 'Pequena emissão em 1987–1988.' });
  c('cz86-10-centavos', '10 centavos', 2.05, 17, [1986, 1987]);
  c('cz86-20-centavos', '20 centavos', 2.55, 19, [1986, 1987]);
  c('cz86-50-centavos', '50 centavos', 3.65, 21, [1986, 1987, 1988]);
  c('cz86-1-cruzado', '1 cruzado', 4.38, 23, [1986, 1987, 1988]);
  c('cz86-5-cruzados', '5 cruzados', 5.21, 25, [1986, 1987, 1988]);
  c('cz86-10-cruzados', '10 cruzados', 6.06, 27, [1987, 1988]);
  ['crianca|Criança', 'homem|Homem', 'mulher|Mulher'].forEach((s) => {
    const [slug, nome] = s.split('|');
    T.push(tipo({ id: 'cz86-100-cruzados-abolicao-' + slug, titulo: '100 cruzados — Centenário da Abolição: ' + nome + ' (1988)', valor: '100 cruzados', categoria: 'moeda_comemorativa', familia: 'Cruzado — Centenário da Abolição (3 moedas)', autoridade: aut, metal: 'A confirmar', peso: 9.95, diam: 31,
      anverso: nome + '; CENTENÁRIO DA ABOLIÇÃO · 1888 1988 · AXÉ.', reverso: 'Valor, BRASIL e padrão de estrelas em braile.', anos: [1988], notas: 'A Wikipédia informa 200.000 por desenho; não lançado como tiragem até conferir.' }));
  });
  // Cruzado Novo
  const FN = 'Cruzado Novo (1989) — profissões';
  const n = (id, valor, tema) => T.push(tipo({ id, titulo: valor + ' — ' + tema, valor, familia: FN, autoridade: aut, metal: 'Aço inoxidável', anverso: tema + '.', reverso: 'Valor e ano.', anos: [1989, '1990?'], notas: 'Peso e diâmetro não publicados na fonte consultada.' }));
  n('czn-1-centavo', '1 centavo', 'Boiadeiro');
  n('czn-5-centavos', '5 centavos', 'Pescador');
  n('czn-10-centavos', '10 centavos', 'Garimpeiro');
  n('czn-50-centavos', '50 centavos', 'Rendeira');
  T.push(tipo({ id: 'czn-1-cruzado-novo-republica', titulo: '1 cruzado novo — Centenário da República (1989)', valor: '1 cruzado novo', categoria: 'moeda_comemorativa', familia: 'Cruzado Novo — comemorativas', autoridade: aut, metal: 'Aço inoxidável', anverso: 'Efígie da República.', reverso: 'Valor e datas 1889–1989.', anos: [1989] }));
  T.push(tipo({ id: 'czn-200-cruzados-novos-republica', titulo: '200 cruzados novos prata — Centenário da República (1989)', valor: '200 cruzados novos', categoria: 'moeda_comemorativa', familia: 'Cruzado Novo — comemorativas', autoridade: aut, metal: 'Prata', anverso: 'Efígie da República.', reverso: 'Valor.', anos: [{ ano: 1989, acabamento: 'prova' }], situacao: 'Não circulante (estojo).' }));
  T.push(tipo({ id: 'czn-1-cruzado-novo-cruz-de-cristo', titulo: '1 cruzado novo — Cruz de Cristo (não lançada)', valor: '1 cruzado novo', categoria: 'moeda_de_prova', familia: 'Cruzado Novo — provas e espécimes', autoridade: aut, metal: 'Aço inoxidável', anverso: 'Cruz de Cristo sobre o mapa do Brasil.', reverso: 'Valor e ano.',
    anos: [{ ano: 1989, acabamento: 'especime', nota: '1 exemplar no acervo do Banco Central.', raridade: 'Raríssima' }, { ano: 1990, acabamento: 'especime', nota: '40 exemplares no acervo do Banco Central.', raridade: 'Raríssima' }],
    historia: 'Moeda prevista para 1990 que não chegou a circular. Cerca de 56 exemplares conhecidos (41 no BC e cerca de 15 com colecionadores).', situacao: 'Nunca emitida.' }));
  return pacote(
    { id: 'cruzado-1986-1990', nome: 'Cruzado (1986) e Cruzado Novo (1989–1990)', inicio: 1986, fim: 1990, ordem: 7, descricao: 'Cruzado do Plano Cruzado (28/02/1986; 1 Cz$ = 1.000 Cr$) e Cruzado Novo do Plano Verão (15/01/1989; 1 NCz$ = 1.000 Cz$).' },
    'Pesos e diâmetros do Cruzado conforme a Wikipédia (tabela); Cruzado Novo sem especificações na fonte.',
    [{ id: 'wiki', referencia: 'Wikipédia: "Cruzado (moeda brasileira)" e "Cruzado novo".', tipo: 'enciclopedia', url: 'https://pt.wikipedia.org/wiki/Cruzado_(moeda_brasileira)' }],
    T, ['cr-cruzado-1986']);
}

/* =====================================================================
 * CRUZEIRO NOVO e CRUZEIRO (1967–1986)
 * ===================================================================== */
function cruzeiro67() {
  const T = [];
  const aut = 'Banco Central do Brasil';
  const S1 = 'Cruzeiro (1967) — 1ª série: Efígie da República';
  const FAO = 'Cruzeiro — série FAO (1975–1978)';
  const S2 = 'Cruzeiro (1979) — 2ª série: agricultura';
  const S3 = 'Cruzeiro (1980) — 3ª série: valores altos';
  const nota = 'Metal, peso e diâmetro não publicados na fonte consultada; metal informado a confirmar.';
  const ef = 'Efígie da República.';
  const r = (v) => 'Valor e ano.';
  const s1 = (id, valor, metal, anos, extra) => T.push(tipo(Object.assign({ id, titulo: valor + ' — Efígie da República (' + metal.replace(/ \(a confirmar\)/, '') + ')', valor, familia: S1, autoridade: aut, metal, anverso: ef, reverso: r(valor), anos, notas: nota }, extra || {})));
  s1('cn67-1-centavo', '1 centavo', 'Aço inoxidável (a confirmar)', [1967, 1969, 1975], { historia: 'Espessura reduzida de 1,4 para 1 mm em 1969. Recolhida em 31/12/1980.' });
  s1('cn67-2-centavos', '2 centavos', 'Aço inoxidável (a confirmar)', [1967, '1969?', '1975?'], { confianca: 'baixa' });
  s1('cn67-5-centavos', '5 centavos', 'Aço inoxidável (a confirmar)', ['1967?', 1969, '1975?'], { confianca: 'baixa' });
  s1('cn67-10-centavos', '10 centavos', 'Cuproníquel / aço inox (a confirmar)', [1967, 1970, 1974, 1975, 1976, 1977, 1978, 1979], { historia: 'Recolhida em 15/08/1984.', notas: nota + ' Provável troca de liga na década de 1970: desmembrar em fichas por liga após conferir.' });
  s1('cn67-20-centavos', '20 centavos', 'Cuproníquel / aço inox (a confirmar)', [1967, 1970, 1975, 1976, 1977, 1978, 1979], { notas: nota + ' Provável troca de liga: desmembrar após conferir.' });
  s1('cn67-50-centavos', '50 centavos', 'Cuproníquel / aço inox (a confirmar)', ['1967?', 1970, '1975?'], { confianca: 'baixa' });
  s1('cn67-1-cruzeiro', '1 cruzeiro', 'Níquel / aço inox (a confirmar)', [1970, 1974, 1975, 1976, 1977, 1978], { historia: 'Primeiro cruzeiro "inteiro" em moeda; reduzido em 1977–1978 por custo do metal. Recolhida em 28/02/1986. A fonte em português cita um ramo de café ao lado do valor.' });
  T.push(tipo({ id: 'cn67-1-cruzeiro-novo-prova-1967', titulo: '1 cruzeiro novo — prova de 1967 (não circulou)', valor: '1 cruzeiro novo', categoria: 'moeda_de_prova', familia: 'Cruzeiro (1967–1986) — provas e ensaios', autoridade: aut, metal: 'A confirmar', anverso: ef, reverso: r(), anos: [{ ano: 1967, acabamento: 'prova' }], historia: 'Emitida somente como prova em 1967; a moeda de 1 cruzeiro só circulou a partir de 1970.', situacao: 'Não circulante.' }));
  // FAO
  const fao = (id, valor, tema, anos) => T.push(tipo({ id, titulo: valor + ' — FAO: ' + tema, valor, categoria: 'moeda_comemorativa', familia: FAO, autoridade: aut, metal: 'Aço inoxidável (a confirmar)', anverso: tema + ' (programa FAO "alimentos para todos").', reverso: r(), anos, historia: 'Moedas mais leves de 1, 2 e 5 centavos. Recolhidas em 31/12/1980.', notas: nota }));
  fao('cn-fao-1-centavo', '1 centavo', 'Cana-de-açúcar', [1975, 1976, 1977, 1978]);
  fao('cn-fao-2-centavos', '2 centavos', 'Soja', ['1975?', '1976?', '1977?', '1978?']);
  fao('cn-fao-5-centavos', '5 centavos', 'Boi zebu', ['1975?', '1976?', '1977?', '1978?']);
  // 2ª série
  T.push(tipo({ id: 'cn79-1-centavo-soja', titulo: '1 centavo — Soja', valor: '1 centavo', familia: S2, autoridade: aut, metal: 'Aço inoxidável (a confirmar)', anverso: 'Soja.', reverso: r(), anos: faixa(1979, 1983), historia: 'Recolhida em 15/08/1984.', notas: nota }));
  T.push(tipo({ id: 'cn79-1-cruzeiro-cana', titulo: '1 cruzeiro — Cana-de-açúcar', valor: '1 cruzeiro', familia: S2, autoridade: aut, metal: 'Aço inoxidável (a confirmar)', anverso: 'Cana-de-açúcar.', reverso: r(), anos: faixa(1979, 1984), historia: 'Recolhida em 28/02/1986.', notas: nota }));
  T.push(tipo({ id: 'cn79-10-centavos-peixes-prova', titulo: '10 centavos — Par de peixes (só prova, não lançada)', valor: '10 centavos', categoria: 'moeda_de_prova', familia: 'Cruzeiro (1967–1986) — provas e ensaios', autoridade: aut, metal: 'A confirmar', anverso: 'Par de peixes.', reverso: r(), anos: [{ ano: '1979?', acabamento: 'prova' }], situacao: 'Não lançada (somente prova).', notas: 'Ano a confirmar.' }));
  T.push(tipo({ id: 'cn79-50-centavos-boi-prova', titulo: '50 centavos — Boi (só prova, não lançada)', valor: '50 centavos', categoria: 'moeda_de_prova', familia: 'Cruzeiro (1967–1986) — provas e ensaios', autoridade: aut, metal: 'A confirmar', anverso: 'Boi.', reverso: r(), anos: [{ ano: '1979?', acabamento: 'prova' }], situacao: 'Não lançada (somente prova).', notas: 'Ano a confirmar.' }));
  // 3ª série
  const s3 = (id, valor, tema, anos, extra) => T.push(tipo(Object.assign({ id, titulo: valor + ' — ' + tema, valor, familia: S3, autoridade: aut, metal: 'Aço inoxidável (a confirmar)', anverso: tema + '.', reverso: r(), anos, notas: nota + ' ' + NOTA_FAIXA }, extra || {})));
  s3('cn80-5-cruzeiros-cafe', '5 cruzeiros', 'Pé de café', [1980, '1981?', '1982?', '1983?', '1984?']);
  s3('cn80-10-cruzeiros-rodovias', '10 cruzeiros', 'Plano rodoviário nacional', [1980, '1981?', '1982?', '1983?', '1984?', '1985?', '1986?'], { historia: 'Recolhida em 30/06/1987.' });
  s3('cn80-20-cruzeiros-igreja', '20 cruzeiros', 'Igreja de São Francisco de Assis', [1981, '1982?', '1983?', '1984?', '1985?', '1986?'], { notas: 'Fontes divergem sobre a cidade da igreja (São João del-Rei ou Ouro Preto). ' + nota });
  s3('cn80-50-cruzeiros-brasilia', '50 cruzeiros', 'Plano Piloto de Brasília', [1981, '1982?', '1983?', '1984?', '1985?', '1986?']);
  s3('cn85-100-cruzeiros', '100 cruzeiros', 'Armas Nacionais', [1985, '1986?'], { historia: 'Lançada no fim de 1985, antecipando o desenho das moedas do Cruzado. Recolhida em 30/06/1987.' });
  s3('cn85-200-cruzeiros', '200 cruzeiros', 'Desenho a conferir', [1985, '1986?'], { confianca: 'baixa' });
  s3('cn85-500-cruzeiros', '500 cruzeiros', 'Desenho a conferir', [1985, '1986?'], { confianca: 'baixa' });
  T.push(tipo({ id: 'cn85-fao-1-cruzeiro', titulo: '1 cruzeiro — edição especial FAO (1985)', valor: '1 cruzeiro', categoria: 'moeda_comemorativa', familia: FAO, autoridade: aut, metal: 'Aço inoxidável (a confirmar)', anverso: 'Edição FAO.', reverso: r(), anos: [1985], notas: nota }));
  T.push(tipo({ id: 'cn85-fao-5-cruzeiros', titulo: '5 cruzeiros — edição especial FAO (1985)', valor: '5 cruzeiros', categoria: 'moeda_comemorativa', familia: FAO, autoridade: aut, metal: 'Aço inoxidável (a confirmar)', anverso: 'Edição FAO.', reverso: r(), anos: [1985], notas: nota }));
  // Comemorativas
  const SESQ = 'Cruzeiro — Sesquicentenário da Independência (1972)';
  T.push(tipo({ id: 'cn72-1-cruzeiro-sesquicentenario', titulo: '1 cruzeiro — Sesquicentenário da Independência (1972)', valor: '1 cruzeiro', categoria: 'moeda_comemorativa', familia: SESQ, autoridade: aut, metal: 'Níquel', anverso: '150 anos da Independência (1822–1972).', reverso: r(), anos: [1972], historia: 'Comemorativa de circulação. Recolhida em 28/02/1986.' }));
  T.push(tipo({ id: 'cn72-20-cruzeiros-sesquicentenario', titulo: '20 cruzeiros prata — Sesquicentenário da Independência (1972)', valor: '20 cruzeiros', categoria: 'moeda_comemorativa', familia: SESQ, autoridade: aut, metal: 'Prata', anverso: '150 anos da Independência.', reverso: r(), anos: [1972], situacao: 'Não circulante.' }));
  T.push(tipo({ id: 'cn72-300-cruzeiros-sesquicentenario', titulo: '300 cruzeiros ouro — Sesquicentenário da Independência (1972)', valor: '300 cruzeiros', categoria: 'moeda_comemorativa', familia: SESQ, autoridade: aut, metal: 'Ouro', anverso: '150 anos da Independência.', reverso: r(), anos: [1972], situacao: 'Não circulante; perdeu valor legal em 15/01/1989.' }));
  T.push(tipo({ id: 'cn75-10-cruzeiros-bc', titulo: '10 cruzeiros prata — 10 anos do Banco Central (1975)', valor: '10 cruzeiros', categoria: 'moeda_comemorativa', familia: 'Cruzeiro — comemorativas', autoridade: aut, metal: 'Prata', anverso: '10 anos do Banco Central (1964–1974).', reverso: r(), anos: [1975], situacao: 'Não circulante.' }));
  return pacote(
    { id: 'cruzeiro-novo-1967-1986', nome: 'Cruzeiro Novo e Cruzeiro (1967–1986)', inicio: 1967, fim: 1986, ordem: 6, descricao: 'Cruzeiro Novo (13/02/1967; 1 NCr$ = 1.000 Cr$), que voltou a se chamar cruzeiro em 15/05/1970, até o Plano Cruzado (1986).' },
    'Anos e desenhos conforme a Wikipédia (inglês e português). Metais, pesos e diâmetros não estão publicados ali: os metais trazem "(a confirmar)". Fichas com mais de uma liga devem ser desmembradas após conferir no Bentes/LMB.',
    [{ id: 'wiki', referencia: 'Wikipédia: "Brazilian cruzeiro (1967–1986)" e "Cruzeiro novo".', tipo: 'enciclopedia', url: 'https://en.wikipedia.org/wiki/Brazilian_cruzeiro_(1967%E2%80%931986)' },
     { id: 'res1100', referencia: 'Resolução do Banco Central sobre o cruzeiro novo (ver pacote anterior).', tipo: 'legislacao', url: null }],
    T, ['cn-centavos-1967', 'cn-cruzeiro-1970']);
}

/* =====================================================================
 * CRUZEIRO (1942–1967)
 * ===================================================================== */
function cruzeiro42() {
  const T = [];
  const aut1 = 'Estado Novo (Getúlio Vargas)', aut2 = 'República de 1946';
  const F1 = 'Cruzeiro (1942) — 1ª emissão: Getúlio Vargas';
  const F2 = 'Cruzeiro (1947) — 2ª emissão: vultos da República';
  const F3 = 'Cruzeiro (1956) — 3ª emissão: Armas Nacionais';
  const FM = 'Cruzeiro (1942) — Mapa do Brasil';
  const F4 = 'Cruzeiro (1965) — Banco Central';
  const nota = 'Peso não publicado na fonte consultada (diâmetro conforme a Wikipédia em inglês).';
  const rv = 'Valor e ano.';
  const t = (o) => T.push(tipo(Object.assign({ reverso: rv, notas: nota }, o)));
  // 1ª emissão — Vargas
  t({ id: 'cz42-10-centavos-vargas-cuproniquel', titulo: '10 centavos — Getúlio Vargas (cuproníquel)', valor: '10 centavos', familia: F1, autoridade: aut1, metal: 'Cuproníquel', diam: 17, anverso: 'Efígie de Getúlio Vargas.', anos: [1942, '1943?'], confianca: 'baixa', historia: 'Primeiras moedas de centavos do cruzeiro saíram em cuproníquel; a liga passou a bronze-alumínio em 1943.' });
  t({ id: 'cz42-10-centavos-vargas', titulo: '10 centavos — Getúlio Vargas (bronze-alumínio)', valor: '10 centavos', familia: F1, autoridade: aut1, metal: 'Bronze-alumínio', diam: 17, anverso: 'Efígie de Getúlio Vargas.', anos: [1943, '1944?', '1945?', '1946?', 1947] });
  t({ id: 'cz42-20-centavos-vargas-cuproniquel', titulo: '20 centavos — Getúlio Vargas (cuproníquel)', valor: '20 centavos', familia: F1, autoridade: aut1, metal: 'Cuproníquel', diam: 19, anverso: 'Efígie de Getúlio Vargas.', anos: [1942, '1943?'], confianca: 'baixa' });
  t({ id: 'cz42-20-centavos-vargas', titulo: '20 centavos — Getúlio Vargas (bronze-alumínio)', valor: '20 centavos', familia: F1, autoridade: aut1, metal: 'Bronze-alumínio', diam: 19, anverso: 'Efígie de Getúlio Vargas.', anos: [1943, '1944?', '1945?', '1946?', '1947?', 1948] });
  t({ id: 'cz42-50-centavos-vargas-cuproniquel', titulo: '50 centavos — Getúlio Vargas (cuproníquel)', valor: '50 centavos', familia: F1, autoridade: aut1, metal: 'Cuproníquel', diam: 21, anverso: 'Efígie de Getúlio Vargas.', anos: [1942, '1943?'], confianca: 'baixa' });
  t({ id: 'cz42-50-centavos-vargas', titulo: '50 centavos — Getúlio Vargas (bronze-alumínio)', valor: '50 centavos', familia: F1, autoridade: aut1, metal: 'Bronze-alumínio', diam: 21, anverso: 'Efígie de Getúlio Vargas.', anos: [1943, '1944?', '1945?', '1946?', 1947] });
  // 2ª emissão
  t({ id: 'cz47-10-centavos-jose-bonifacio', titulo: '10 centavos — José Bonifácio', valor: '10 centavos', familia: F2, autoridade: aut2, metal: 'Bronze-alumínio', diam: 17, anverso: 'Efígie de José Bonifácio.', anos: [1947, '1948?', '1949?', '1950?', '1951?', '1952?', '1953?', '1954?', 1955], notas: nota + ' ' + NOTA_FAIXA });
  t({ id: 'cz48-20-centavos-rui-barbosa', titulo: '20 centavos — Rui Barbosa', valor: '20 centavos', familia: F2, autoridade: aut2, metal: 'Bronze-alumínio', diam: 19, anverso: 'Efígie de Rui Barbosa.', anos: [1948, '1949?', '1950?', '1951?', '1952?', '1953?', '1954?', '1955?', 1956], notas: nota + ' ' + NOTA_FAIXA });
  t({ id: 'cz48-50-centavos-dutra', titulo: '50 centavos — Eurico Gaspar Dutra', valor: '50 centavos', familia: F2, autoridade: aut2, metal: 'Bronze-alumínio', diam: 21, anverso: 'Efígie do presidente Eurico Gaspar Dutra.', anos: [1948, '1949?', '1950?', '1951?', '1952?', '1953?', '1954?', '1955?', 1956], notas: nota + ' ' + NOTA_FAIXA });
  // Mapa
  t({ id: 'cz42-1-cruzeiro-mapa', titulo: '1 cruzeiro — Mapa do Brasil (bronze-alumínio)', valor: '1 cruzeiro', familia: FM, autoridade: aut1, metal: 'Bronze-alumínio', diam: 23, anverso: 'Mapa do Brasil em relevo.', anos: faixa(1942, 1956).map((y, i, a) => (i === 0 || i === a.length - 1 ? y : y + '?')), notas: nota + ' ' + NOTA_FAIXA });
  t({ id: 'cz42-2-cruzeiros-mapa', titulo: '2 cruzeiros — Mapa do Brasil (bronze-alumínio)', valor: '2 cruzeiros', familia: FM, autoridade: aut1, metal: 'Bronze-alumínio', diam: 25, anverso: 'Mapa do Brasil em relevo.', anos: faixa(1942, 1956).map((y) => (y === 1945 ? y : y + '?')), confianca: 'baixa', notas: nota + ' Faixa de anos não publicada; 1945 confirmado.' });
  t({ id: 'cz42-5-cruzeiros-mapa', titulo: '5 cruzeiros — Mapa do Brasil (bronze-alumínio)', valor: '5 cruzeiros', familia: FM, autoridade: aut1, metal: 'Bronze-alumínio', diam: 27, anverso: 'Mapa do Brasil em relevo.', anos: [1942, 1943], historia: 'Não foi cunhada depois de 1943.' });
  // 3ª emissão — Armas
  t({ id: 'cz56-10-centavos-armas', titulo: '10 centavos — Armas Nacionais (alumínio)', valor: '10 centavos', familia: F3, autoridade: aut2, metal: 'Alumínio', diam: 17, anverso: 'Armas Nacionais.', anos: [1956, '1957?', '1958?', '1959?', '1960?', 1961], notas: nota + ' ' + NOTA_FAIXA });
  t({ id: 'cz56-20-centavos-armas', titulo: '20 centavos — Armas Nacionais (alumínio)', valor: '20 centavos', familia: F3, autoridade: aut2, metal: 'Alumínio', anverso: 'Armas Nacionais.', anos: ['1956?', '1957?', '1958?', '1959?', '1960?', '1961?'], confianca: 'baixa', notas: 'Anos e diâmetro não publicados na fonte.' });
  t({ id: 'cz56-50-centavos-armas-pequena', titulo: '50 centavos — Armas Nacionais, módulo 17 mm (1956)', valor: '50 centavos', familia: F3, autoridade: aut2, metal: 'Bronze-alumínio (a confirmar)', diam: 17, anverso: 'Armas Nacionais.', anos: [1956] });
  t({ id: 'cz57-50-centavos-armas', titulo: '50 centavos — Armas Nacionais, módulo 21 mm (alumínio)', valor: '50 centavos', familia: F3, autoridade: aut2, metal: 'Alumínio', diam: 21, anverso: 'Armas Nacionais.', anos: [1957, '1958?', '1959?', '1960?', 1961], notas: nota + ' ' + NOTA_FAIXA });
  t({ id: 'cz56-1-cruzeiro-armas', titulo: '1 cruzeiro — Armas Nacionais, 19 mm (bronze-alumínio, 1956)', valor: '1 cruzeiro', familia: F3, autoridade: aut2, metal: 'Bronze-alumínio', diam: 19, anverso: 'Armas Nacionais.', anos: [1956] });
  t({ id: 'cz57-1-cruzeiro-armas', titulo: '1 cruzeiro — Armas Nacionais, 23 mm (alumínio)', valor: '1 cruzeiro', familia: F3, autoridade: aut2, metal: 'Alumínio', diam: 23, anverso: 'Armas Nacionais.', anos: [1957, '1958?', '1959?', '1960?', '1961?'], notas: nota + ' ' + NOTA_FAIXA });
  t({ id: 'cz56-2-cruzeiros-armas', titulo: '2 cruzeiros — Armas Nacionais, 21 mm (bronze-alumínio, 1956)', valor: '2 cruzeiros', familia: F3, autoridade: aut2, metal: 'Bronze-alumínio', diam: 21, anverso: 'Armas Nacionais.', anos: [1956] });
  t({ id: 'cz57-2-cruzeiros-armas', titulo: '2 cruzeiros — Armas Nacionais, 25 mm (alumínio)', valor: '2 cruzeiros', familia: F3, autoridade: aut2, metal: 'Alumínio', diam: 25, anverso: 'Armas Nacionais.', anos: ['1957?', '1958?', '1959?', '1960?', 1961], notas: nota + ' ' + NOTA_FAIXA });
  // 1965
  t({ id: 'cz65-10-cruzeiros', titulo: '10 cruzeiros — Mapa do Brasil (1965)', valor: '10 cruzeiros', familia: F4, autoridade: 'Banco Central do Brasil (Regime militar)', metal: 'A confirmar', diam: 23, anverso: 'Mapa do Brasil em relevo.', anos: [1965], historia: 'Primeiras moedas do Banco Central. Perderam valor em fevereiro de 1968.' });
  t({ id: 'cz65-20-cruzeiros', titulo: '20 cruzeiros (1965)', valor: '20 cruzeiros', familia: F4, autoridade: 'Banco Central do Brasil (Regime militar)', metal: 'A confirmar', diam: 25, anverso: 'Desenho a conferir.', anos: [1965], confianca: 'baixa' });
  t({ id: 'cz65-50-cruzeiros', titulo: '50 cruzeiros — Efígie da República (1965)', valor: '50 cruzeiros', familia: F4, autoridade: 'Banco Central do Brasil (Regime militar)', metal: 'A confirmar', diam: 17, anverso: 'Efígie da República.', anos: [1965] });
  // Ensaios
  T.push(tipo({ id: 'cz64-100-200-cruzeiros-ensaio', titulo: '100 e 200 cruzeiros — projeto de 1964 (não emitido)', valor: '100 cruzeiros', categoria: 'ensaio_monetario', familia: 'Cruzeiro (1942–1967) — ensaios e provas', autoridade: 'Banco Central do Brasil', metal: 'A confirmar', anverso: 'A conferir.', reverso: rv,
    anos: [{ ano: '1964?', acabamento: 'ensaio', texto: '1964' }], confianca: 'baixa', inicio: 1964, fim: 1964, situacao: 'Nunca circulou.',
    historia: 'A Lei 4.511/1964 previa moedas de 100, 200 e 500 cruzeiros; só as de 10, 20 e 50 saíram em 1965. Os projetos de 100 e 200 foram suspensos.',
    notas: 'Registro para catalogar eventuais ensaios ou provas desses projetos. Confirme a existência de peças no Bentes/LMB antes de tratar como moeda conhecida.' }));
  return pacote(
    { id: 'cruzeiro-1942-1967', nome: 'Cruzeiro (1942–1967)', inicio: 1942, fim: 1967, ordem: 5, descricao: 'O cruzeiro, instituído pelo DL 4.791/1942 em substituição ao mil-réis (1 cruzeiro = 1.000 réis), e suas moedas até a reforma de 1967. Os centavos foram desmonetizados em 1964.' },
    'Diâmetros e faixas de anos conforme a Wikipédia (inglês). Pesos não publicados. Anos dentro de faixas aparecem "a confirmar".',
    [{ id: 'wiki', referencia: 'Wikipédia: "Brazilian cruzeiro (1942–1967)" e "Cruzeiro (1942–1967)".', tipo: 'enciclopedia', url: 'https://en.wikipedia.org/wiki/Brazilian_cruzeiro_(1942%E2%80%931967)' },
     { id: 'dl4791', referencia: 'Decreto-Lei n.º 4.791, de 05/10/1942 — institui o cruzeiro.', tipo: 'legislacao', url: 'https://www2.camara.leg.br/legin/fed/declei/1940-1949/decreto-lei-4791-5-outubro-1942-414513-publicacaooriginal-1-pe.html' }],
    T, ['cz-centavos-1942', 'cz-cruzeiros-1942', 'cz-altos-1956']);
}

/* =====================================================================
 * REPÚBLICA — RÉIS (1889–1942)
 * Fonte principal: moedasdobrasil.com.br (peso, diâmetro, espessura, tiragem por ano, variantes),
 * com o número KM conferido em worldcoinscatalog.com.
 * ===================================================================== */
function republica() {
  const T = [];
  const A1 = 'República dos Estados Unidos do Brasil (República Velha)';
  const A2 = 'Era Vargas';
  const R = ['mdb', 'km', 'bentes', 'lmb'];
  /** y(1900, 1718000) | y(1893, null, 'nota') */
  const y = (ano, tiragem, nota, raridade, extra) => Object.assign({ ano, tiragem: tiragem ?? undefined, nota, raridade }, extra || {});
  const t = (o) => T.push(tipo(Object.assign({ refs: R, confianca: 'alta' }, o)));
  const v = (id, tipo_anomalia, titulo, descricao_tecnica, anos, raridade, dica_foto) => ({ id, tipo_anomalia, titulo, descricao_tecnica, anos: anos.map(String), raridade: raridade || null, dica_foto: dica_foto || null, confianca: 'media' });

  /* ---- 1889–1912: bronze, cuproníquel e prata do início da República ---- */
  const F89 = 'República (1889) — primeiras moedas';
  const armas = 'Armas Nacionais; REPUBLICA DOS ESTADOS UNIDOS DO BRAZIL e a era entre estrelas.';
  t({ id: 'rep89-20-reis', titulo: '20 réis — "Vintém poupado, vintém ganho" (bronze)', valor: '20 réis', familia: F89, autoridade: A1, metal: 'Bronze', peso: 7, diam: 25, espessura: 1.8, borda: 'Lisa', anverso: armas, reverso: 'Valor 20 RÉIS em círculo perolado; VINTEM POUPADO, VINTEM GANHO.',
    anos: [y(1889, 630000, 'Cunhadas em 1890.'), y(1893, null, '250.000 somando 1893 e 1894.'), y(1894, null, '250.000 somando 1893 e 1894.'), y(1895, 2117500), y(1896, 490000), y(1897, 272500), y(1898, 300000), y(1899, 1065000), y(1900, 1717991), y(1901, 712500), y(1904, 850000), y(1905, 1075000), y(1906, 215000), y(1908, 4557500), y(1909, 1215000), y(1910, 827500), y(1911, 1545000), y(1912, 480000)],
    historia: 'Mantém o desenho do troco do fim do Império, com as Armas da República. Não constam cunhagens com data 1902, 1903 e 1907.',
    variantes: [v('rep89-20-reis-cruzeiro-5-estrelas', 'variante_de_desenho', '1889 — Cruzeiro do Sul com 5 estrelas', 'O padrão tem o Cruzeiro do Sul com 6 estrelas; existe 1889 com 5 estrelas (Prober B-1760H). Tiragem incluída na das 6 estrelas.', [1889], null, 'Macro do Cruzeiro do Sul, contando as estrelas.')] });
  t({ id: 'rep89-40-reis', titulo: '40 réis — "A economia faz a prosperidade" (bronze)', valor: '40 réis', familia: F89, autoridade: A1, metal: 'Bronze', peso: 12, diam: 30, espessura: 2.1, borda: 'Lisa', anverso: 'Colar de 21 estrelas, legenda, era e Cruzeiro do Sul de 5 estrelas ao centro.', reverso: 'Valor 40 RÉIS em círculo perolado; A ECONOMIA FAZ A PROSPERIDADE.',
    anos: [y(1889, 1780517, 'Cunhadas de 1890 a 1892.'), y(1893, 1085000), y(1894, null, '770.000 somando 1894 e 1895 (cunhadas em 1895).'), y(1895, null, '770.000 somando 1894 e 1895.'), y(1896, 191250), y(1897, 1236250), y(1898, 300000), y(1900, 2115000), y(1901, 525000), y(1907, 217500), y(1908, 4638750), y(1909, 4226250), y(1910, 847500), y(1911, 1660000), y(1912, 818750)] });
  t({ id: 'rep89-100-reis', titulo: '100 réis — "15 de novembro de 1889" (cuproníquel, fundo linhado)', valor: '100 réis', familia: F89, autoridade: A1, metal: 'Cuproníquel', peso: 10, diam: 27, espessura: 2, borda: 'Lisa', anverso: 'Colar de 21 estrelas, legenda, era e Cruzeiro do Sul ao centro.', reverso: 'Valor 100 RÉIS em campo linhado; ORDEM E PROGRESSO * 15 DE NOVEMBRO DE 1889.',
    anos: [y(1889, 8553500, 'Cunhadas de 1889 a 1892.'), y(1893, 3589000), y(1894, 1181000), y(1895, 2308000), y(1896, 3390000), y(1897, 2875000), y(1898, 3685000), y(1899, 2990000), y(1900, 539000)] });
  t({ id: 'rep89-200-reis', titulo: '200 réis — "15 de novembro de 1889" (cuproníquel, fundo linhado)', valor: '200 réis', familia: F89, autoridade: A1, metal: 'Cuproníquel', peso: 15, diam: 32, espessura: 2.3, borda: 'Lisa', anverso: 'Colar de 21 estrelas, legenda, era e Cruzeiro do Sul ao centro.', reverso: 'Valor 200 RÉIS em campo linhado; ORDEM E PROGRESSO * 15 DE NOVEMBRO DE 1889.',
    anos: [y(1889, 5340463, 'Cunhadas de 1889 a 1892.'), y(1893, 2585500), y(1894, 1561500), y(1895, 1633000), y(1896, 2850000), y(1897, 2405000), y(1898, 3925000), y(1899, 2723500), y(1900, 330000)] });
  const efPrata = 'Busto da República com barrete frígio; legenda e 1889 entre estrelas.';
  t({ id: 'rep89-500-reis-prata', titulo: '500 réis — República de barrete frígio (prata, 1889)', valor: '500 réis', familia: F89, autoridade: A1, metal: 'Prata', peso: 6.37, diam: 25, espessura: 1.3, borda: 'Serrilhada', anverso: efPrata, reverso: 'Cruzeiro do Sul em anel de 21 estrelas; ORDEM E PROGRESSO e o valor entre estrelas.', anos: [y(1889, 4541168)], historia: 'Primeiras moedas de prata da República. Iniciais F.C. (Francisco José Pinto Carneiro).' });
  t({ id: 'rep89-1000-reis-prata', titulo: '1.000 réis — República de barrete frígio (prata, 1889)', valor: '1.000 réis', familia: F89, autoridade: A1, metal: 'Prata', peso: 12.75, diam: 30, espessura: 2, borda: 'Serrilhada', anverso: efPrata, reverso: 'Cruzeiro do Sul em anel de 21 estrelas; ORDEM E PROGRESSO e o valor.', anos: [y(1889, 295641)], historia: 'Iniciais F.C. (Francisco José Pinto Carneiro).' });
  t({ id: 'rep91-2000-reis-prata', titulo: '2.000 réis — "série das 3 cabeças" (prata, 1891–1897)', valor: '2.000 réis', familia: F89, autoridade: A1, metal: 'Prata', peso: 25.5, diam: 37, espessura: 2, borda: 'Serrilhada', anverso: 'Cabeça da República laureada; legenda e era entre estrelas.', reverso: 'Colar de 21 estrelas com o Cruzeiro do Sul, ramagens e escudete; ORDEM E PROGRESSO · DOIS MIL RÉIS.',
    anos: [y(1891, 40000, null, 'Rara'), y(1896, 10000, null, 'Raríssima'), y(1897, 160000, null, 'Escassa')], historia: 'Cunhada só em três datas.' });
  // Ouro
  const FO = 'República — ouro (1889–1922)';
  const bustoOuro = 'Busto da República com barrete frígio; legenda e era.';
  t({ id: 'rep89-10000-reis-ouro', titulo: '10.000 réis — ouro (1889–1922)', valor: '10.000 réis', familia: FO, autoridade: A1, metal: 'Ouro', teor: '916 2/3 ‰', peso: 8.96, diam: 22.5, espessura: 1.6, borda: 'Serrilhada', anverso: bustoOuro, reverso: 'Armas Nacionais; ORDEM E PROGRESSO e o valor.',
    anos: [y(1889, 4182), y(1892, 2289), y(1893, 4, null, 'Raríssima'), y(1895, 306, '4 exemplares conhecidos.', 'Raríssima'), y(1896, 383, 'Exemplar único conhecido.', 'Raríssima'), y(1897, 421), y(1898, 216, 'Nenhum exemplar conhecido.', 'Raríssima'), y(1899, 238), y(1901, 111, 'Cunhadas em 1902.', 'Raríssima'), y(1902, 1, 'Existência duvidosa.', 'Raríssima', { confirmada: false }), y(1903, 391), y(1904, 541), y(1906, 572), y(1907, 878), y(1908, 689), y(1909, 1069), y(1910, 186, 'Segundo Caffarelli, só existe na Casa da Moeda.', 'Raríssima'), y(1911, 137, null, 'Raríssima'), y(1914, 969, '3 exemplares conhecidos.', 'Raríssima'), y(1915, 4314), y(1916, 4720), y(1919, 526), y(1921, 2435), y(1922, 6, 'Caffarelli registra 8 exemplares.', 'Raríssima')],
    historia: 'Depois de 1891 o ouro serviu só para pagamentos no exterior; tiragens pequenas e muitas datas raríssimas.' });
  t({ id: 'rep89-20000-reis-ouro', titulo: '20.000 réis — ouro, sem valor expresso (1889–1922)', valor: '20.000 réis', familia: FO, autoridade: A1, metal: 'Ouro', teor: '916 2/3 ‰', peso: 17.93, diam: 30, espessura: 1.8, borda: 'Serrilhada', anverso: bustoOuro, reverso: 'Cruzeiro do Sul em anel de 21 estrelas; ORDEM E PROGRESSO – 15 DE NOVEMBRO DE 1889. Sem valor expresso.',
    anos: [y(1889, 27496, 'Produzidas em 1889, 1890 e 1891.'), y(1892, 7738), y(1893, 4303), y(1894, 4267), y(1895, 4811), y(1896, 7043), y(1897, 10600), y(1898, 14300), y(1899, 9558), y(1900, 7551), y(1901, 784), y(1902, 884, '6 exemplares conhecidos.', 'Raríssima'), y(1903, 675), y(1904, 444), y(1906, 396, '3 exemplares conhecidos.', 'Raríssima'), y(1907, 3310), y(1908, 6001), y(1909, 4427), y(1910, 5119), y(1911, 8467), y(1912, 4878), y(1913, 5182), y(1914, 1980), y(1917, 2269), y(1918, 1216), y(1921, 5924), y(1922, 2681)],
    historia: 'Última moeda de ouro brasileira de circulação; abandonada em 1922.' });

  /* ---- 1900: IV Centenário do Descobrimento ---- */
  const F00 = 'República — IV Centenário do Descobrimento (1900)';
  const c00 = (o) => t(Object.assign({ categoria: 'moeda_comemorativa', familia: F00, autoridade: A1, metal: 'Prata', teor: '916 2/3 ‰', borda: 'Serrilhada' }, o));
  c00({ id: 'rep00-400-reis-descobrimento', titulo: '400 réis — IV Centenário do Descobrimento (1900)', valor: '400 réis', peso: 5.1, diam: 22.8, anverso: 'Comemorativa 1500–1900.', reverso: 'Valor.', anos: [y(1900, 55000)] });
  c00({ id: 'rep00-1000-reis-descobrimento', titulo: '1.000 réis — IV Centenário do Descobrimento (1900)', valor: '1.000 réis', peso: 12.75, diam: 30.3, espessura: 2, anverso: '1000 RÉIS em coroa de folhas, com as datas 1500 e 1900.', reverso: 'Cabeça feminina da República; LIBERTAS, navio, locomotiva e arado.', anos: [y(1900, 33000)] });
  c00({ id: 'rep00-2000-reis-descobrimento', titulo: '2.000 réis — IV Centenário do Descobrimento (1900)', valor: '2.000 réis', peso: 25.5, diam: 37, espessura: 2.6, anverso: 'Caravela de Cabral e Cruzeiro do Sul.', reverso: 'Valor.', anos: [y(1900, 20079)] });
  c00({ id: 'rep00-4000-reis-descobrimento', titulo: '4.000 réis — IV Centenário do Descobrimento (1900)', valor: '4.000 réis', peso: 51, diam: 50.6, espessura: 3, anverso: 'Cabral com a bandeira e o chapéu; sol raiado.', reverso: '4000 RÉIS sobre os escudos de Portugal e do Brasil.', anos: [y(1900, 6850, 'Total das versões de 16 e 20 raios.')],
    historia: 'A maior moeda de prata brasileira. Atenção a falsificações chinesas.',
    notas: 'A fonte traz "Au 916 2/3" na versão de 20 raios, mas o material indicado é prata; registrado como prata.',
    variantes: [v('rep00-4000-reis-16-raios', 'variante_de_desenho', 'Sol com 16 raios (KM 502.1)', 'Versão com 16 raios no sol atrás de Cabral.', [1900], null, 'Foto do sol, contando os raios.'), v('rep00-4000-reis-20-raios', 'variante_de_desenho', 'Sol com 20 raios (KM 502.2)', 'Versão com 20 raios no sol atrás de Cabral.', [1900], null, 'Foto do sol, contando os raios.')] });

  /* ---- 1901: cuproníquel MCMI ---- */
  const F01 = 'República — cuproníquel "MCMI" (1901)';
  const c01 = (id, valor, peso, diam, esp, tir) => t({ id, titulo: valor + ' — Abundância / República (cuproníquel, MCMI)', valor, familia: F01, autoridade: A1, metal: 'Cuproníquel', peso, diam, espessura: esp, borda: 'Lisa',
    casas: ['Hamburgo, Birmingham, Viena, Paris e Bruxelas (cunhagem no exterior)'], anverso: 'Alegoria da Abundância; data em algarismos romanos MCMI. Iniciais PT (Paulin Tasset).', reverso: 'Efígie da República e o valor.', anos: [y(1901, tir)], historia: 'Desenhos de Rodolfo Bernardelli, cunhagem no exterior. Mais de 161 milhões de peças na série; Caffarelli data boa parte da produção em 1902, toda com data MCMI.' });
  c01('rep01-100-reis', '100 réis', 5, 21, 1.8, 75000000);
  c01('rep01-200-reis', '200 réis', 8, 25, 2.1, 60000000);
  c01('rep01-400-reis', '400 réis', 12, 30, 2.1, 26250000);

  /* ---- 1906–1913: prata "peso em gramas" ---- */
  const F06 = 'República — prata (1906–1913)';
  const anv06 = 'Efígie da República (desenho a conferir).', rev06 = 'Valor, peso em gramas e ano (a conferir).';
  t({ id: 'rep06-500-reis', titulo: '500 réis — prata "peso em gramas" (1906–1912)', valor: '500 réis', familia: F06, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 5, diam: 22, espessura: 1.6, borda: 'Serrilhada', anverso: anv06, reverso: rev06,
    anos: [y(1906, 352000), y(1907, 1282000), y(1908, 498000), y(1911, 8000, null, 'Muito escassa'), y(1912, 2000, null, 'Muito escassa')],
    variantes: [v('rep06-500-reis-reis-sem-acento', 'variante_de_legenda', 'RÉIS sem acento (REIS)', 'Legenda grafada REIS, sem o acento. Tiragem não documentada (Bentes 523.01.02 e 523.03.03; Vieira P-564/565/566).', [1906, 1907, 1908], null, 'Macro da palavra RÉIS.')] });
  t({ id: 'rep06-1000-reis', titulo: '1.000 réis — prata "peso em gramas" (1906–1912)', valor: '1.000 réis', familia: F06, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 10, diam: 26, espessura: 2.1, borda: 'Serrilhada', anverso: anv06, reverso: rev06,
    anos: [y(1906, 420000), y(1907, 1939000), y(1908, 1624000), y(1909, 816000), y(1910, 2354000), y(1911, 2810000), y(1912, 528000)],
    variantes: [v('rep06-1000-reis-reiz', 'erro_de_legenda', 'RÉIZ (com Z)', 'Legenda grafada RÉIZ. Raríssimas (Amato P-693/P-694; Bentes 522.01.03 e 522.04.02).', [1906, 1909], 'Raríssima', 'Macro da palavra RÉIZ.'),
      v('rep06-1000-reis-1907-sem-ponto', 'variante_de_desenho', '1907 sem ponto nos estiletes', 'Variante não catalogada citada pela fonte.', [1907], null, 'Macro dos estiletes.')] });
  t({ id: 'rep06-2000-reis', titulo: '2.000 réis — prata "peso em gramas" (1906–1912)', valor: '2.000 réis', familia: F06, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 20, diam: 33, espessura: 2.6, borda: 'Serrilhada', anverso: anv06, reverso: rev06,
    anos: [y(1906, 256000), y(1907, 2683000), y(1908, 1707000), y(1910, 584500), y(1911, 1928500), y(1912, 361000)], historia: 'Não consta data 1909.',
    variantes: [v('rep06-2000-reis-o-aberto', 'variante_de_desenho', '"O" aberto', 'Letra O aberta na legenda (Amato P-695c/P-696c; Bentes 521.01.02 e 521.02.02).', [1906, 1907], null, 'Macro da letra O.'),
      v('rep06-2000-reis-1908-ponto', 'variante_de_desenho', '1908 com ponto', 'Variante com ponto (Vieira P-553C).', [1908], null, null)] });
  const anv12 = 'Busto da República em anel de 21 estrelas ligadas.', rev12 = 'Armas sobre o valor; BRASIL com S.';
  t({ id: 'rep12-500-reis', titulo: '500 réis — estrelas ligadas (prata, 1912)', valor: '500 réis', familia: F06, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 5, diam: 22, espessura: 1.7, borda: 'Serrilhada', anverso: anv12, reverso: rev12, anos: [y(1912, 220000)] });
  t({ id: 'rep12-1000-reis', titulo: '1.000 réis — estrelas ligadas (prata, 1912–1913)', valor: '1.000 réis', familia: F06, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 10, diam: 26, espessura: 2.15, borda: 'Serrilhada', anverso: anv12, reverso: rev12, anos: [y(1912, 1042000), y(1913, 2525000)] });
  t({ id: 'rep12-2000-reis', titulo: '2.000 réis — estrelas ligadas (prata, 1912–1913)', valor: '2.000 réis', familia: F06, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 20, diam: 33, espessura: 2.75, borda: 'Serrilhada', anverso: anv12, reverso: rev12, anos: [y(1912, 380000), y(1913, 394500, 'Bentes registra 395 mil.')] });
  ['500 réis|5', '1.000 réis|10', '2.000 réis|20'].forEach((s) => {
    const [valor, peso] = s.split('|');
    t({ id: 'rep13-' + valor.replace('.', '').replace(' réis', '') + '-reis', titulo: valor + ' — tipo de 1913 (prata)', valor, familia: F06, autoridade: A1, metal: 'Prata (a confirmar)', peso: +peso, anverso: 'A conferir.', reverso: 'A conferir.', anos: [1913], confianca: 'baixa',
      notas: 'Tipo separado de 1913 listado no catálogo KM (n.º 512–514), sem desenho, especificações ou tiragem na fonte consultada. Peso presumido igual ao padrão em gramas; conferir no Bentes.' });
  });
  t({ id: 'rep14-400-reis', titulo: '400 réis — República com a Constituição (cuproníquel, 1914)', valor: '400 réis', familia: F06, autoridade: A1, metal: 'Cuproníquel', peso: 12, diam: 30, espessura: 2, borda: 'Lisa', anverso: 'Armas Nacionais completas, feixe de varas, RÉIS 400 RÉIS e a data 1914 no exergo.', reverso: 'República de barrete frígio segurando a Constituição (LEX), Cruzeiro do Sul e 21 estrelas.',
    anos: [y(1914, 1578000, '645.750 cunhadas em 1914 e 932.250 em 1915, todas com data 1914.')], situacao: 'Não chegou a circular oficialmente.',
    variantes: [v('rep14-400-reis-pescoco-alto', 'variante_de_desenho', 'Pescoço alto (comprido)', 'Busto da República com pescoço longo (Amato E-192A). Proporção entre os dois tipos não registrada.', [1914], null, 'Perfil do pescoço.'),
      v('rep14-400-reis-pescoco-baixo', 'variante_de_desenho', 'Pescoço baixo (curto)', 'Busto com pescoço curto (Amato E-192; Prober N-1914H).', [1914], null, 'Perfil do pescoço.')] });

  /* ---- 1918–1935: níqueis ---- */
  const F18 = 'República — "níqueis" de troco (1918–1935)';
  const rev18 = 'Cabeça da República em colar de 21 estrelas.';
  const naoCirc = (a) => y(a, 50, 'Não circularam.', 'Raríssima');
  t({ id: 'rep18-20-reis', titulo: '20 réis — cuproníquel (1918–1935)', valor: '20 réis', familia: F18, autoridade: A1, metal: 'Cuproníquel', peso: 2, diam: 15.5, espessura: 1.3, borda: 'Lisa', anverso: 'Valor sobre RÉIS em ornato floral.', reverso: rev18,
    anos: [y(1918, 372500), y(1919, 2870000), y(1920, 825000), y(1921, 1020000), y(1927, 52500), naoCirc(1935)],
    variantes: [v('rep18-20-reis-sem-ponto', 'variante_de_legenda', 'Sem ponto (KM 516.1)', 'Versão sem o ponto, cunhada de 1918 a 1920; o tipo padrão tem ponto (KM 516.2).', [1918, 1919, 1920], null, 'Macro da legenda, onde fica o ponto.')] });
  const n18 = (id, valor, peso, diam, esp, anos, extra) => t(Object.assign({ id, titulo: valor + ' — Efígie da República (cuproníquel, 1918–1935)', valor, familia: F18, autoridade: A1, metal: 'Cuproníquel', peso, diam, espessura: esp, borda: 'Lisa', anverso: 'Efígie da República.', reverso: rev18, anos }, extra || {}));
  n18('rep18-50-reis', '50 réis', 3, 17, 1.8, [y(1918, 558000), y(1919, 2556000), y(1920, 72000), y(1921, 682000), y(1922, 176000, '16 mil cunhadas em 1923.'), y(1925, 128000), y(1926, 194000), y(1931, 20000), naoCirc(1935)]);
  n18('rep18-100-reis', '100 réis', 5, 21, 1.8, [[1918, 600000], [1919, 1219000], [1920, 1251000], [1921, 853000], [1922, 547000], [1923, 956000], [1924, 1478000], [1925, 2502000], [1926, 1807000], [1927, 1451000], [1928, 1514000], [1929, 2503000], [1930, 2398000], [1931, 2500000], [1932, 948000], [1933, 1314000], [1934, 3614000], [1935, 3442000]].map(([a, n]) => y(a, n)), { historia: 'O "tostão" de cuproníquel.' });
  n18('rep18-200-reis', '200 réis', 8, 25, 2, [[1918, 625000], [1919, 882000], [1920, 1657000], [1921, 1135000], [1922, 678000], [1923, 1655000], [1924, 1750000], [1925, 2082000], [1926, 324000], [1927, 1806000], [1928, 782000], [1929, 2440000], [1930, 1697000], [1931, 1830000], [1932, 761000], [1933, 173000], [1934, 612000], [1935, 1329000]].map(([a, n]) => y(a, n)));
  n18('rep18-400-reis', '400 réis', 12, 30, 2.1, [[1918, 491250], [1919, 891000], [1920, 1521000], [1921, 870750], [1922, 1275000], [1923, 764250], [1925, 2047500], [1926, 1033500], [1927, 738000], [1929, 868500], [1930, 1031000], [1931, 1430500], [1932, 587500], [1935, 225000]].map(([a, n]) => y(a, n)), { historia: 'O "quatrocentão".' });

  /* ---- 1922: Centenário da Independência ---- */
  const F22 = 'República — Centenário da Independência (1922)';
  const anv22 = 'Efígies de D. Pedro I e de Epitácio Pessoa ("duas caras"); legenda com D. PEDRO I.', rev22 = 'Valor e as datas 1822–1922.';
  t({ id: 'rep22-500-reis', titulo: '500 réis — Centenário da Independência (bronze-alumínio)', valor: '500 réis', categoria: 'moeda_comemorativa', familia: F22, autoridade: A1, metal: 'Bronze-alumínio', teor: 'Cu 910, Al 90', peso: 4, diam: 22.5, espessura: 1.5, borda: 'Serrilhada', anverso: anv22, reverso: rev22,
    anos: [y(1922, 13744000, '776.000 cunhadas em 1922 e 12.968.000 em 1923, todas com data 1922.')], historia: 'Primeira moeda brasileira de bronze-alumínio; comemorativa de circulação.',
    variantes: [v('rep22-500-reis-bbasil', 'erro_de_legenda', 'BBASIL (KM 521.2)', 'Erro de legenda: BBASIL em vez de BRASIL.', [1922], 'Rara', 'Macro da palavra BBASIL.'), v('rep22-500-reis-ponto-pedro', 'variante_de_legenda', 'Com ou sem ponto após D. PEDRO I', 'Variação do ponto final em D. PEDRO I.', [1922], null, 'Macro de D. PEDRO I.')] });
  t({ id: 'rep22-1000-reis', titulo: '1.000 réis — Centenário da Independência (bronze-alumínio)', valor: '1.000 réis', categoria: 'moeda_comemorativa', familia: F22, autoridade: A1, metal: 'Bronze-alumínio', teor: 'Cu 910, Al 90', peso: 8, diam: 26.7, espessura: 2.2, borda: 'Serrilhada', anverso: anv22, reverso: rev22,
    anos: [y(1922, 16698000, '1.409.000 cunhadas em 1922 e 15.289.000 em 1923, todas com data 1922.')],
    variantes: [v('rep22-1000-reis-bbasil', 'erro_de_legenda', 'BBASIL (KM 522.2)', 'Erro de legenda: BBASIL em vez de BRASIL.', [1922], 'Rara', 'Macro da palavra BBASIL.'), v('rep22-1000-reis-disco-fino', 'variante_de_desenho', 'Disco fino', 'Variante em disco mais fino citada pela fonte.', [1922], null, 'Foto da borda ao lado de uma comum.')] });
  t({ id: 'rep22-2000-reis-prata-900', titulo: '2.000 réis — Centenário da Independência (prata 900)', valor: '2.000 réis', categoria: 'moeda_comemorativa', familia: F22, autoridade: A1, metal: 'Prata', teor: '900 ‰', peso: 8, diam: 26, espessura: 1.8, borda: 'Serrilhada', anverso: anv22, reverso: rev22, anos: [y(1922, 359570)],
    variantes: [v('rep22-2000-reis-a-traco', 'variante_de_legenda', 'A de REPÚBLICA com e sem traço', 'O A de REPÚBLICA aparece com e sem a barra.', [1922], null, 'Macro do A.')] });
  t({ id: 'rep22-2000-reis-prata-500', titulo: '2.000 réis — Centenário da Independência (prata 500)', valor: '2.000 réis', categoria: 'moeda_comemorativa', familia: F22, autoridade: A1, metal: 'Prata', teor: '500 ‰', peso: 8, diam: 26, espessura: 1.9, borda: 'Serrilhada', anverso: anv22, reverso: rev22, anos: [y(1922, 1200000)], historia: 'Mesma moeda em prata de título mais baixo (KM 523a).' });

  /* ---- 1924–1934 ---- */
  const F24 = 'República — bronze-alumínio e prata (1924–1934)';
  t({ id: 'rep24-500-reis', titulo: '500 réis — bronze-alumínio (1924–1930)', valor: '500 réis', familia: F24, autoridade: A1, metal: 'Bronze-alumínio', anverso: 'Efígie da República (a conferir).', reverso: 'Valor e ano.', anos: [1924, '1925?', '1926?', '1927?', '1928?', '1929?', 1930], confianca: 'media', notas: 'Faixa 1924–1930 conforme o catálogo KM (n.º 524). Peso, diâmetro e tiragens não obtidos.' });
  t({ id: 'rep24-1000-reis', titulo: '1.000 réis — bronze-alumínio (1924–1931)', valor: '1.000 réis', familia: F24, autoridade: A1, metal: 'Bronze-alumínio', anverso: 'Efígie da República (a conferir).', reverso: 'Valor e ano; monograma JV.', anos: [1924, '1925?', '1926?', '1927?', '1928?', '1929?', '1930?', 1931], confianca: 'media', historia: 'A Wikipédia chama a peça de 1931 de "Fortuna".', notas: 'Faixa 1924–1931 conforme o catálogo KM (n.º 525). Peso, diâmetro e tiragens não obtidos.' });
  t({ id: 'rep24-2000-reis', titulo: '2.000 réis — prata (1924–1934)', valor: '2.000 réis', familia: F24, autoridade: A1, metal: 'Prata (a confirmar)', anverso: 'Efígie da República (a conferir).', reverso: 'Valor e ano.', anos: [1924, '1925?', '1926?', '1927?', '1928?', '1929?', '1930?', '1931?', '1932?', '1933?', 1934], confianca: 'baixa', notas: 'Faixa 1924–1934 conforme o catálogo KM (n.º 526). Metal, especificações e tiragens não obtidos.' });

  /* ---- 1932: Vicentinas ---- */
  const F32 = 'República — IV Centenário da Colonização, "Vicentinas" (1932)';
  const estojo = 'Inclui 214 peças em estojos oficiais.';
  const c32 = (o) => t(Object.assign({ categoria: 'moeda_comemorativa', familia: F32, autoridade: A2, historia: 'Série comemorativa dos 400 anos da fundação de São Vicente (1532–1932). Desenhos de Calmon Barreto.' }, o));
  c32({ id: 'rep32-100-reis-tibirica', titulo: '100 réis — Cacique Tibiriçá (Vicentina)', valor: '100 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 5, diam: 21, espessura: 1.8, borda: 'Lisa', anverso: 'Busto do cacique Tibiriçá; IV CENTENARIO DA COLONIZAÇÃO DO BRASIL 1532–1932.', reverso: 'Panóplia indígena e o valor.', anos: [y(1932, 1012214, estojo)] });
  c32({ id: 'rep32-200-reis-caravela', titulo: '200 réis — Esfera armilar e caravela (Vicentina)', valor: '200 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 8, diam: 25, espessura: 2, borda: 'Lisa', anverso: 'Esfera armilar.', reverso: 'Caravela e o valor.', anos: [y(1932, 596214, estojo)] });
  c32({ id: 'rep32-400-reis-mapa', titulo: '400 réis — Mapa e meridiano de Tordesilhas (Vicentina)', valor: '400 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 12, diam: 30, espessura: 2, borda: 'Lisa', anverso: 'Mapa da América do Sul com o meridiano de Tordesilhas.', reverso: 'Cruz da Ordem de Cristo e o valor.', anos: [y(1932, 416214, estojo)] });
  c32({ id: 'rep32-500-reis-joao-ramalho', titulo: '500 réis — João Ramalho, a "casaquinha" (Vicentina)', valor: '500 réis', metal: 'Bronze-alumínio', teor: 'Cu 910, Al 90', peso: 4, diam: 22.5, espessura: 1.5, borda: 'Serrilhada', anverso: 'Busto de João Ramalho.', reverso: 'Gibão de bandeirante e o valor.', anos: [y(1932, 34214, estojo, 'Escassa')] });
  c32({ id: 'rep32-1000-reis-martim-afonso', titulo: '1.000 réis — Martim Afonso de Sousa (Vicentina)', valor: '1.000 réis', metal: 'Bronze-alumínio', teor: 'Cu 910, Al 90', peso: 8, diam: 26.7, espessura: 2.1, borda: 'Serrilhada', anverso: 'Martim Afonso de Sousa de corpo inteiro.', reverso: 'Armas de Martim Afonso e o valor.', anos: [y(1932, 59214, estojo)] });
  c32({ id: 'rep32-2000-reis-joao-iii', titulo: '2.000 réis — D. João III (Vicentina, prata)', valor: '2.000 réis', metal: 'Prata', teor: '500 ‰', peso: 8, diam: 26, espessura: 1.8, borda: 'Serrilhada', anverso: 'Busto de D. João III.', reverso: 'Armas reais de D. João III; REI DPORTUGALL e o valor.', anos: [y(1932, 695214, estojo)] });

  /* ---- 1935–1938: Brasileiros Ilustres ---- */
  const F35 = 'República — Brasileiros Ilustres, 1ª série (1935–1938)';
  const il = (o) => t(Object.assign({ familia: F35, autoridade: A2 }, o));
  il({ id: 'rep35-500-reis-feijo-disco-fino', titulo: '500 réis — Regente Feijó, 1ª emissão (1935)', valor: '500 réis', metal: 'Bronze-alumínio', anverso: 'Regente Feijó.', reverso: 'Coluna coríntia e o valor.', anos: [1935], confianca: 'baixa', notas: 'A fonte cita uma emissão de 1935 com relevo mais fraco que a de 1936–1938 (disco grosso). Especificações e tiragem não obtidas.' });
  il({ id: 'rep35-1000-reis-anchieta', titulo: '1.000 réis — Padre Anchieta, 1ª emissão (1935)', valor: '1.000 réis', metal: 'Bronze-alumínio', anverso: 'Padre José de Anchieta.', reverso: 'Livro aberto e o valor.', anos: [1935], confianca: 'media', notas: 'Catálogo KM n.º 534. Especificações e tiragem não obtidas.' });
  il({ id: 'rep35-2000-reis-caxias', titulo: '2.000 réis — Duque de Caxias, 1ª emissão (1935)', valor: '2.000 réis', metal: 'Bronze-alumínio', anverso: 'Duque de Caxias.', reverso: 'Punho de espada e o valor.', anos: [1935], confianca: 'media', notas: 'Catálogo KM n.º 535. Especificações e tiragem não obtidas.' });
  il({ id: 'rep36-100-reis-tamandare', titulo: '100 réis — Almirante Tamandaré', valor: '100 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 4.5, diam: 20, espessura: 1.8, borda: 'Lisa', anverso: 'Almirante Tamandaré.', reverso: 'Valor (desenho a conferir).', anos: [y(1936, 2078500), y(1937, 7905000), y(1938, 8617500)] });
  il({ id: 'rep36-200-reis-maua', titulo: '200 réis — Barão de Mauá', valor: '200 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 6, diam: 23, espessura: 1.8, borda: 'Lisa', anverso: 'Barão de Mauá.', reverso: 'Locomotiva e o valor.', anos: [y(1936, 3028500), y(1937, 6505500), y(1938, 5787000)] });
  il({ id: 'rep36-300-reis-carlos-gomes', titulo: '300 réis — Carlos Gomes', valor: '300 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 8, diam: 25, espessura: 2, borda: 'Lisa', anverso: 'Antônio Carlos Gomes.', reverso: 'Lira e o valor.', anos: [y(1936, 2256000), y(1937, 4507000), y(1938, 3752500)] });
  il({ id: 'rep36-400-reis-oswaldo-cruz', titulo: '400 réis — Oswaldo Cruz', valor: '400 réis', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', peso: 10, diam: 28, espessura: 2.1, borda: 'Lisa', anverso: 'Oswaldo Cruz.', reverso: 'Lamparina e o valor.', anos: [y(1936, 3927500), y(1937, 3111000), y(1938, 2680500)], notas: 'Outro catálogo dá 2.079.000 para 1936.' });
  il({ id: 'rep36-500-reis-feijo', titulo: '500 réis — Regente Feijó (disco grosso, 1936–1938)', valor: '500 réis', metal: 'Bronze-alumínio', teor: 'Cu 910, Al 90', peso: 5, diam: 22.5, espessura: 1.8, borda: 'Serrilhada', anverso: 'Regente Feijó.', reverso: 'Coluna coríntia e o valor.', anos: [y(1936, null, '1.326.000 somando 1936 e 1937.'), y(1937, null, '1.326.000 somando 1936 e 1937.'), y(1938, 4451000)] });
  il({ id: 'rep36-1000-reis-anchieta', titulo: '1.000 réis — Padre Anchieta (1936–1938)', valor: '1.000 réis', metal: 'Bronze-alumínio', teor: 'Cu 900, Al 100', peso: 7, diam: 24.5, espessura: 2.1, borda: 'Serrilhada', anverso: 'Padre José de Anchieta.', reverso: 'Livro aberto e o valor.', anos: [y(1936, null, '926.000 somando 1936 e 1937.'), y(1937, null, '926.000 somando 1936 e 1937.'), y(1938, 4157000)],
    variantes: [v('rep36-1000-reis-anchieta-borda-poligonal', 'outro', '1938 com borda poligonal', 'Borda poligonal em vez de serrilhada (Amato V-159A; Bentes 632.04). A fonte pergunta se é rara ou falsa.', [1938], 'Rara (autenticidade discutida)', 'Foto da borda.')] });
  il({ id: 'rep36-2000-reis-caxias', titulo: '2.000 réis — Duque de Caxias, borda serrilhada (1936–1938)', valor: '2.000 réis', metal: 'Bronze-alumínio', teor: 'Cu 900, Al 80, Zn 20', peso: 9, diam: 26.5, espessura: 2.35, borda: 'Serrilhada', anverso: 'Duque de Caxias.', reverso: 'Punho de espada e o valor.', anos: [y(1936, null, '665.000 somando 1936 e 1937.'), y(1937, null, '665.000 somando 1936 e 1937.'), y(1938, null, '2.543.000 somando bordas serrilhada e poligonal.')] });
  il({ id: 'rep37-2000-reis-caxias-poligonal', titulo: '2.000 réis — Duque de Caxias, borda poligonal (KM 548)', valor: '2.000 réis', metal: 'Bronze-alumínio', teor: 'Cu 900, Al 80, Zn 20', peso: 9, diam: 26.5, espessura: 2.35, borda: 'Poligonal', anverso: 'Duque de Caxias.', reverso: 'Punho de espada e o valor.', confianca: 'media',
    anos: [y(1937, null, 'Caffarelli acredita que não foi cunhada e que os exemplares seriam falsos.', 'Rara (autenticidade discutida)', { confirmada: false }), y(1938, null, '2.543.000 somando bordas serrilhada e poligonal.')] });
  il({ id: 'rep36-5000-reis-santos-dumont', titulo: '5.000 réis — Santos Dumont (prata)', valor: '5.000 réis', metal: 'Prata', teor: '600 ‰', peso: 10, diam: 27.5, espessura: 2.1, borda: 'Serrilhada', anverso: 'Alberto Santos Dumont.', reverso: 'Valor (desenho a conferir).', anos: [y(1936, 1986000), y(1937, 414000), y(1938, 994000)], historia: 'Última emissão de prata em réis (Ag 600).' });

  /* ---- 1938–1942: Getúlio Vargas ---- */
  const FV = 'República — série Getúlio Vargas (1938–1942)';
  const gv = (val, peso, diam, esp, t38, t40, t42) => {
    const base = { valor: val, familia: FV, autoridade: A2, peso, diam, espessura: esp, borda: 'Ondulada', anverso: 'Busto de Getúlio Vargas à esquerda, legenda interrompida.', reverso: 'Valor e ano.' };
    const slug = val.replace(' réis', '');
    t(Object.assign({ id: 'rep38-' + slug + '-reis-vargas', titulo: val + ' — Getúlio Vargas (cuproníquel, 1938–1940)', metal: 'Cuproníquel', teor: 'Cu 750, Ni 250', anos: [y(1938, t38), y(1940, t40)], historia: 'Lançada para comemorar o 1º aniversário da Constituição de 10/11/1937.' }, base));
    t(Object.assign({ id: 'rep42-' + slug + '-reis-vargas-rosa', titulo: val + ' — Getúlio Vargas (cuproníquel "rosa", 1942)', metal: 'Cuproníquel rosa', teor: 'Cu 880, Ni 120', anos: [y(1942, t42)], historia: 'Mais cobre na liga, daí a cor rosada. Última emissão em réis.' }, base));
  };
  gv('100 réis', 2.5, 17, 1.5, 8106000, 8797000, 1285000);
  gv('200 réis', 3.5, 19, 1.5, 7666000, 10161000, 1966000);
  gv('300 réis', 4.5, 21, 1.7, 12080000, 8124000, 2020000);
  gv('400 réis', 5.5, 23, 1.9, 10620000, 7312000, 1496000);

  /* ---- 1939: Brasileiros Ilustres, 2ª série (centenários) ---- */
  const F39 = 'República — Brasileiros Ilustres, 2ª série: centenários (1939)';
  const c39 = (o) => t(Object.assign({ familia: F39, autoridade: A2, metal: 'Bronze-alumínio', teor: 'Cu 900, Al 80, Zn 20', reverso: 'Valor e as datas 1839–1939.' }, o));
  c39({ id: 'rep39-500-reis-machado-de-assis', titulo: '500 réis — Machado de Assis (1939)', valor: '500 réis', peso: 5, diam: 22.5, espessura: 1.8, borda: 'Serrilhada', anverso: 'Machado de Assis.', anos: [y(1939, 5928000)] });
  c39({ id: 'rep39-1000-reis-tobias-barreto', titulo: '1.000 réis — Tobias Barreto (1939)', valor: '1.000 réis', peso: 7, diam: 24.5, espessura: 2.1, borda: 'Serrilhada', anverso: 'Tobias Barreto; marca do gravador BR (Benedito Ribeiro).', anos: [y(1939, 9586000)] });
  c39({ id: 'rep39-2000-reis-floriano', titulo: '2.000 réis — Floriano Peixoto (1939)', valor: '2.000 réis', peso: 9, diam: 26.5, espessura: 2.35, borda: 'Poligonal (conforme a fonte)', anverso: 'Floriano Peixoto; marca do gravador OM (Orlando Maia).', anos: [y(1939, 5048000)] });

  return pacote(
    { id: 'republica-reis-1889-1942', nome: 'República Velha e Era Vargas — Réis (1889–1942)', inicio: 1889, fim: 1942, ordem: 4, descricao: 'As moedas em réis da República, da Proclamação (15/11/1889) até o Decreto-Lei n.º 4.791 (05/10/1942), que instituiu o cruzeiro.' },
    'Peso, diâmetro, espessura, tiragem por ano e variantes conforme o catálogo do site Moedas do Brasil (que cita Tenor & Pellizzari, Caffarelli, Bentes, Amato, Prober e Vieira); números KM conferidos no World Coins Catalog. Tiragens de anos somados aparecem na nota, não como tiragem. Os tipos de 1913 (KM 512–514), 1924–1934 e a 1ª emissão de 1935 ainda estão sem especificações.',
    [{ id: 'mdb', referencia: 'Moedas do Brasil: História e Numismática — catálogo por série (s=15 a 26).', tipo: 'base_online', url: 'http://www.moedasdobrasil.com.br/series.asp' },
     { id: 'wcc', referencia: 'World Coins Catalog — Brasil (números KM).', tipo: 'base_online', url: 'https://www.worldcoinscatalog.com/brazil' }],
    T, ['rep-prata-1889', 'rep-cuproniquel-1901', 'rep-bronze-1889', 'rep-niquel-1936']);
}

/* ---------- gravação ---------- */
const saidas = { 'republica-reis-1889-1942.json': republica(), 'real-1994-atual.json': real(), 'cruzeiro-1990-1994.json': cruzeiro90(), 'cruzado-1986-1990.json': cruzado(), 'cruzeiro-novo-1967-1986.json': cruzeiro67(), 'cruzeiro-1942-1967.json': cruzeiro42() };
let total = 0, totalDatas = 0;
for (const [nome, p] of Object.entries(saidas)) {
  const ids = new Set();
  p.tipos.forEach((t) => { if (ids.has(t.id)) throw new Error('id repetido: ' + t.id); ids.add(t.id); });
  fs.writeFileSync(path.join(PASTA, nome), JSON.stringify(p, null, 1) + '\n');
  const nd = p.tipos.reduce((a, t) => a + t.datas.length, 0);
  total += p.tipos.length; totalDatas += nd;
  console.log(nome.padEnd(32), String(p.tipos.length).padStart(3), 'tipos', String(nd).padStart(4), 'datas');
}
console.log('Total:', total, 'tipos,', totalDatas, 'datas.');
