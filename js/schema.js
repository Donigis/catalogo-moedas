/* schema.js — validação do "pacote de período" dentro do app (sem dependências).
 * Espelha schema/pacote-periodo.schema.json. Retorna erros (bloqueiam a importação)
 * e avisos (importação permitida, mas o usuário é alertado).
 */
(function () {
  'use strict';

  const FORMATO = 'catalogo-numismatico-br/pacote-periodo';
  const FRASE_TIRAGEM = 'Desconhecida / Não documentada';
  const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

  const CATEGORIAS = {
    moeda_nacional: 'Moeda nacional',
    moeda_estrangeira_circulante: 'Estrangeira circulante',
    contramarca_carimbo: 'Contramarca / carimbo',
    recunho: 'Recunho',
    obsidional: 'Obsidional',
    moeda_provincial: 'Moeda provincial',
    moeda_comemorativa: 'Comemorativa',
    moeda_de_prova: 'Prova (proof / espécime)',
    ensaio_monetario: 'Ensaio monetário (pattern)',
    prova_de_material: 'Prova de material / metal',
    outra: 'Outra'
  };

  /** Acabamento de cada data (schema 1.3+): separa a peça comum da prova, do ensaio e da prova de material. */
  const ACABAMENTOS = {
    circulacao: 'Circulação',
    flor_de_cunho: 'Flor de cunho (BU / série oficial)',
    prova: 'Prova (proof)',
    prova_de_material: 'Prova de material',
    ensaio: 'Ensaio',
    especime: 'Espécime'
  };

  /** Agrupa as categorias especiais (usado em filtros e etiquetas). */
  const CATEGORIAS_PROVA = ['moeda_de_prova', 'ensaio_monetario', 'prova_de_material'];

  const ANOMALIAS = {
    recunho: 'Recunho', contramarca_carimbo: 'Contramarca/carimbo', carimbo_duplo: 'Carimbo duplo',
    carimbo_invertido: 'Carimbo invertido', data_emendada: 'Data emendada', erro_de_legenda: 'Erro de legenda',
    variante_de_legenda: 'Variante de legenda', variante_de_desenho: 'Variante de desenho', mula_hibrida: 'Mula / híbrida',
    cunho_trocado: 'Cunho trocado', eixo_girado: 'Eixo girado / reverso invertido', cunhagem_descentrada: 'Descentrada',
    dupla_cunhagem: 'Dupla cunhagem', cunho_quebrado: 'Cunho quebrado', refabricacao_restrike: 'Refabricação / restrike',
    falsificacao_de_epoca: 'Falsificação de época', falsificacao_moderna: 'Falsificação moderna', outro: 'Outro'
  };

  const CONFIANCA = ['alta', 'media', 'baixa'];

  function tipoDe(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v; }
  function ehTexto(v) { return typeof v === 'string'; }
  function ehTextoOuNulo(v) { return v === null || v === undefined || typeof v === 'string'; }
  function ehNumPositivoOuNulo(v) { return v === null || v === undefined || (typeof v === 'number' && v > 0); }
  function ehInteiroOuNulo(v) { return v === null || Number.isInteger(v); }

  /** Chave estável de uma data dentro do Tipo (usada na mesclagem e nas fotos). */
  function chaveData(d) {
    const letra = (d.letra_monetaria || '').trim().toLowerCase();
    // Prova, ensaio etc. da mesma data ganham chave (e lugar de foto) próprios; circulação mantém a chave antiga.
    const acab = d.acabamento && d.acabamento !== 'circulacao' ? '|' + d.acabamento : '';
    return (String(d.ano_texto || d.ano || '').trim().toLowerCase() + '|' + letra + acab)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9|]+/g, '-').replace(/-+/g, '-').replace(/(^-|-$)/g, '');
  }

  const LADOS = ['anverso', 'reverso', 'detalhe', 'borda'];
  const DATAURL = /^data:image\/(jpeg|png|webp);base64,/;

  /** Valida a lista opcional "imagens" (schema 1.1+) de um Tipo, data ou variante. */
  function validarImagens(lista, cam, e) {
    if (lista === undefined) return;
    if (!Array.isArray(lista)) { e(cam, 'deve ser lista'); return; }
    lista.forEach((im, k) => {
      const ci = cam + '[' + k + ']';
      if (tipoDe(im) !== 'object') { e(ci, 'deve ser objeto'); return; }
      if (!LADOS.includes(im.lado)) e(ci + '.lado', 'anverso | reverso | detalhe | borda');
      if (im.origem !== undefined && !['referencia', 'colecao'].includes(im.origem)) e(ci + '.origem', 'referencia | colecao');
      if (im.dataUrl !== undefined && !(ehTexto(im.dataUrl) && DATAURL.test(im.dataUrl))) e(ci + '.dataUrl', 'deve começar com data:image/jpeg|png|webp;base64,');
      ['fonte', 'autor', 'licenca', 'url_origem'].forEach((k2) => { if (!ehTextoOuNulo(im[k2])) e(ci + '.' + k2, 'texto ou null'); });
      if (im.possuo !== undefined && typeof im.possuo !== 'boolean') e(ci + '.possuo', 'true/false');
      if (im.verificacao !== undefined && tipoDe(im.verificacao) !== 'object') e(ci + '.verificacao', 'deve ser objeto');
      else if (im.verificacao && im.verificacao.confianca !== undefined && !CONFIANCA.includes(im.verificacao.confianca)) e(ci + '.verificacao.confianca', 'alta | media | baixa');
    });
  }

  function validarPacote(p) {
    const erros = [];
    const avisos = [];
    const e = (cam, msg) => erros.push(cam + ': ' + msg);
    const a = (cam, msg) => avisos.push(cam + ': ' + msg);

    if (tipoDe(p) !== 'object') return { ok: false, erros: ['O arquivo não contém um objeto JSON.'], avisos };
    if (p.formato !== FORMATO) e('formato', 'deve ser "' + FORMATO + '"');
    if (!ehTexto(p.versao_schema) || !/^1\.\d+\.\d+$/.test(p.versao_schema)) e('versao_schema', 'deve ser 1.x.y');

    const per = p.periodo;
    if (tipoDe(per) !== 'object') e('periodo', 'obrigatório');
    else {
      if (!ehTexto(per.id) || !SLUG.test(per.id)) e('periodo.id', 'slug minúsculo com hífens (ex.: colonia-1500-1815)');
      if (!ehTexto(per.nome) || per.nome.length < 3) e('periodo.nome', 'obrigatório');
      if (!Number.isInteger(per.inicio)) e('periodo.inicio', 'ano inteiro');
      if (!Number.isInteger(per.fim)) e('periodo.fim', 'ano inteiro');
      if (Number.isInteger(per.inicio) && Number.isInteger(per.fim) && per.fim < per.inicio) e('periodo', 'fim antes do início');
    }

    const fontes = new Set();
    if (p.fontes !== undefined) {
      if (!Array.isArray(p.fontes)) e('fontes', 'deve ser lista');
      else p.fontes.forEach((f, i) => {
        if (!f || !ehTexto(f.id) || !SLUG.test(f.id)) e('fontes[' + i + '].id', 'slug obrigatório');
        else fontes.add(f.id);
        if (!f || !ehTexto(f.referencia)) e('fontes[' + i + '].referencia', 'obrigatório');
      });
    }

    if (p.tipos_obsoletos !== undefined && !(Array.isArray(p.tipos_obsoletos) && p.tipos_obsoletos.every((x) => ehTexto(x) && SLUG.test(x)))) e('tipos_obsoletos', 'lista de ids (slug)');
    if (!Array.isArray(p.tipos)) { e('tipos', 'deve ser lista'); return { ok: false, erros, avisos }; }

    const ids = new Set();
    p.tipos.forEach((t, i) => {
      const c = 'tipos[' + i + (t && t.id ? ' ' + t.id : '') + ']';
      if (tipoDe(t) !== 'object') { e(c, 'deve ser objeto'); return; }
      if (!ehTexto(t.id) || !SLUG.test(t.id)) e(c + '.id', 'slug obrigatório');
      else if (ids.has(t.id)) e(c + '.id', 'repetido no pacote');
      else ids.add(t.id);
      if (!Array.isArray(t.denominacoes) || !t.denominacoes.length) e(c + '.denominacoes', 'lista com ao menos 1 valor');
      if (!CATEGORIAS[t.categoria]) e(c + '.categoria', 'valor inválido: ' + t.categoria);
      if (!CONFIANCA.includes(t.confianca)) e(c + '.confianca', 'alta | media | baixa');

      const o = t.origem;
      if (tipoDe(o) !== 'object') e(c + '.origem', 'obrigatório');
      else {
        if (!ehTexto(o.pais)) e(c + '.origem.pais', 'obrigatório');
        if (!Array.isArray(o.casas_da_moeda)) e(c + '.origem.casas_da_moeda', 'lista obrigatória');
        if (typeof o.estrangeira !== 'boolean') e(c + '.origem.estrangeira', 'true/false');
      }

      const pe = t.periodo_emissao;
      if (tipoDe(pe) !== 'object') e(c + '.periodo_emissao', 'obrigatório');
      else {
        if (!ehInteiroOuNulo(pe.inicio) || !ehInteiroOuNulo(pe.fim)) e(c + '.periodo_emissao', 'inicio/fim inteiros ou null');
        if (per && Number.isInteger(pe.inicio) && Number.isInteger(per.inicio) && (pe.inicio > per.fim || (Number.isInteger(pe.fim) && pe.fim < per.inicio))) {
          a(c + '.periodo_emissao', 'fora do intervalo do período');
        }
      }

      const tec = t.tecnico;
      if (tipoDe(tec) !== 'object' || !ehTexto(tec.metal)) e(c + '.tecnico.metal', 'obrigatório');
      else (tec.especificacoes_por_valor || []).forEach((s, j) => {
        if (!ehTexto(s.valor)) e(c + '.tecnico.especificacoes_por_valor[' + j + '].valor', 'obrigatório');
        if (!ehNumPositivoOuNulo(s.peso_g)) e(c + '...peso_g', 'número > 0 ou null');
        if (!ehNumPositivoOuNulo(s.diametro_mm)) e(c + '...diametro_mm', 'número > 0 ou null');
      });

      if (!Array.isArray(t.datas)) e(c + '.datas', 'lista obrigatória');
      else {
        const chaves = new Set();
        t.datas.forEach((d, j) => {
          const cd = c + '.datas[' + j + ']';
          if (!ehInteiroOuNulo(d.ano)) e(cd + '.ano', 'inteiro ou null');
          if (!ehTexto(d.ano_texto) || !d.ano_texto.trim()) e(cd + '.ano_texto', 'obrigatório');
          if (!ehTextoOuNulo(d.letra_monetaria)) e(cd + '.letra_monetaria', 'texto ou null');
          if (d.acabamento !== undefined && d.acabamento !== null && !ACABAMENTOS[d.acabamento]) e(cd + '.acabamento', 'valor inválido: ' + d.acabamento);
          if (d.confirmada !== undefined && typeof d.confirmada !== 'boolean') e(cd + '.confirmada', 'true/false');
          const tir = d.tiragem;
          if (!(Number.isInteger(tir) && tir >= 0) && tir !== FRASE_TIRAGEM) {
            e(cd + '.tiragem', 'inteiro ou exatamente "' + FRASE_TIRAGEM + '"');
          }
          validarImagens(d.imagens, cd + '.imagens', e);
          const k = chaveData(d);
          if (chaves.has(k)) e(cd, 'data duplicada (mesmo ano_texto + letra)');
          chaves.add(k);
        });
        if (!t.datas.length) a(c + '.datas', 'Tipo sem nenhuma data');
      }

      if (!Array.isArray(t.variantes)) e(c + '.variantes', 'lista obrigatória (pode ser vazia)');
      else t.variantes.forEach((v, j) => {
        const cv = c + '.variantes[' + j + ']';
        if (!ehTexto(v.id) || !SLUG.test(v.id)) e(cv + '.id', 'slug obrigatório');
        else if (ids.has(v.id)) e(cv + '.id', 'id repetido');
        else ids.add(v.id);
        if (!ANOMALIAS[v.tipo_anomalia]) e(cv + '.tipo_anomalia', 'valor inválido: ' + v.tipo_anomalia);
        if (!ehTexto(v.titulo)) e(cv + '.titulo', 'obrigatório');
        if (!ehTexto(v.descricao_tecnica)) e(cv + '.descricao_tecnica', 'obrigatório');
        if (v.confianca !== undefined && !CONFIANCA.includes(v.confianca)) e(cv + '.confianca', 'alta | media | baixa');
        validarImagens(v.imagens, cv + '.imagens', e);
      });
      validarImagens(t.imagens, c + '.imagens', e);

      (t.referencias || []).forEach((r) => { if (fontes.size && !fontes.has(r)) a(c + '.referencias', 'fonte "' + r + '" não declarada em "fontes"'); });
    });

    return { ok: erros.length === 0, erros, avisos };
  }

  window.Schema = { LADOS, FORMATO, FRASE_TIRAGEM, CATEGORIAS, CATEGORIAS_PROVA, ACABAMENTOS, ANOMALIAS, CONFIANCA, chaveData, validarPacote };
})();
