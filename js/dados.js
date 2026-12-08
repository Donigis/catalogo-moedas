/* dados.js — importação, mesclagem, exportação e backup.
 *
 * MESCLAR (padrão): Tipos são casados por "id"; datas por (ano_texto + letra_monetaria);
 *   variantes por "id"; fontes por "id"; especificações técnicas por "valor".
 *   Campo vindo vazio/nulo NÃO apaga o que já existe; campo preenchido substitui.
 *   Listas simples (denominacoes, casas_da_moeda, referencias, valores, anos) são unidas.
 * SUBSTITUIR: apaga os Tipos daquele período e grava os do pacote.
 * Em ambos os modos fotos e dados da coleção (possuo/estado/notas) são preservados,
 * porque ficam em stores separadas e presos ao id do Tipo/data/variante.
 */
(function () {
  'use strict';
  const S = () => window.Schema;
  const CAMPOS_INTERNOS = ['periodoId', '_local', '_obsoleto'];

  const vazio = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function uniao(a, b) {
    const out = (a || []).slice();
    (b || []).forEach((x) => { if (!out.some((y) => igual(x, y))) out.push(x); });
    return out;
  }

  function mesclarPorChave(antigos, novos, chaveFn, mesclarItem) {
    const out = (antigos || []).map(clone);
    const indice = new Map(out.map((x, i) => [chaveFn(x), i]));
    let adicionados = 0, alterados = 0;
    (novos || []).forEach((n) => {
      const k = chaveFn(n);
      if (indice.has(k)) {
        const i = indice.get(k);
        const m = mesclarItem(out[i], n);
        if (!igual(m, out[i])) alterados++;
        out[i] = m;
      } else {
        out.push(clone(n)); indice.set(k, out.length - 1); adicionados++;
      }
    });
    return { lista: out, adicionados, alterados };
  }

  const LISTAS_UNIR = new Set(['denominacoes', 'casas_da_moeda', 'referencias', 'valores', 'anos']);

  /** Mescla rasa recursiva: objetos são mesclados campo a campo, listas simples unidas. */
  function mesclarObjeto(antigo, novo) {
    const out = clone(antigo || {});
    Object.keys(novo || {}).forEach((k) => {
      const v = novo[k];
      if (vazio(v) && typeof v !== 'boolean') return;
      if (LISTAS_UNIR.has(k) && Array.isArray(v)) out[k] = uniao(out[k], v);
      else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = mesclarObjeto(out[k], v);
      else out[k] = clone(v);
    });
    return out;
  }

  function mesclarTipo(antigo, novo, rel) {
    const base = mesclarObjeto(
      Object.assign({}, antigo, { datas: undefined, variantes: undefined, tecnico: undefined }),
      Object.assign({}, novo, { datas: undefined, variantes: undefined, tecnico: undefined })
    );
    // técnico: especificações casadas por valor
    const tecA = antigo.tecnico || {}, tecN = novo.tecnico || {};
    const espec = mesclarPorChave(tecA.especificacoes_por_valor, tecN.especificacoes_por_valor, (s) => s.valor, mesclarObjeto);
    base.tecnico = mesclarObjeto(Object.assign({}, tecA, { especificacoes_por_valor: undefined }), Object.assign({}, tecN, { especificacoes_por_valor: undefined }));
    base.tecnico.especificacoes_por_valor = espec.lista;

    const datas = mesclarPorChave(antigo.datas, novo.datas, S().chaveData, mesclarObjeto);
    const vars = mesclarPorChave(antigo.variantes, novo.variantes, (v) => v.id, mesclarObjeto);
    base.datas = datas.lista;
    base.variantes = vars.lista;
    rel.datasNovas += datas.adicionados; rel.datasAlteradas += datas.alterados;
    rel.variantesNovas += vars.adicionados; rel.variantesAlteradas += vars.alterados;
    Object.keys(base).forEach((k) => base[k] === undefined && delete base[k]);
    return base;
  }

  /* ---------- fotos embutidas (schema 1.1: campo "imagens") ---------- */

  /** Tira as fotos (dataUrl) de um pacote e devolve [{alvo, imagem}]; no pacote fica só o crédito. */
  function extrairImagens(tipos) {
    const fotos = [];
    const tirar = (lista, alvo) => (lista || []).map((im) => {
      if (im && im.dataUrl) fotos.push({ alvo, imagem: im });
      const meta = Object.assign({}, im); delete meta.dataUrl;
      return meta;
    });
    const limpos = tipos.map((t0) => {
      const t = Object.assign({}, t0);
      if (t.imagens) t.imagens = tirar(t.imagens, t.id);
      t.datas = (t.datas || []).map((d) => (d.imagens ? Object.assign({}, d, { imagens: tirar(d.imagens, t.id + '#data:' + S().chaveData(d)) }) : d));
      t.variantes = (t.variantes || []).map((v) => (v.imagens ? Object.assign({}, v, { imagens: tirar(v.imagens, t.id + '#var:' + v.id) }) : v));
      return t;
    });
    return { tipos: limpos, fotos };
  }

  /**
   * Grava fotos importadas. Regras de proteção:
   *  - foto colocada à mão (sem "credito") nunca é substituída;
   *  - foto da sua peça (origem colecao) não é trocada por foto de referência.
   */
  async function gravarFotosImportadas(fotos) {
    const rel = { fotosNovas: 0, fotosTrocadas: 0, fotosPreservadas: 0, possuoMarcados: 0 };
    for (const { alvo, imagem } of fotos) {
      const id = alvo + '|' + imagem.lado;
      const atual = await DB.get('imagens', id);
      const origem = imagem.origem || 'referencia';
      if (atual && (!atual.credito || (atual.credito.origem === 'colecao' && origem === 'referencia'))) { rel.fotosPreservadas++; continue; }
      const blob = await Imagens.dataURLParaBlob(imagem.dataUrl);
      await Imagens.gravarRegistro({
        id, alvo, lado: imagem.lado, blob,
        tipoMime: blob.type || 'image/jpeg',
        nome: (imagem.fonte || 'importada') + ' — ' + imagem.lado,
        criado_em: new Date().toISOString(),
        credito: { origem, fonte: imagem.fonte || null, autor: imagem.autor || null, licenca: imagem.licenca || null, url_origem: imagem.url_origem || null, verificacao: imagem.verificacao || null }
      });
      if (atual) rel.fotosTrocadas++; else rel.fotosNovas++;
      if (imagem.possuo && origem === 'colecao') {
        const col = await DB.get('colecao', alvo);
        if (!col || col.possuo === undefined) {
          await DB.put('colecao', Object.assign({}, col || { alvo }, { possuo: true, atualizado_em: new Date().toISOString() }));
          rel.possuoMarcados++;
        }
      }
    }
    return rel;
  }

  async function lerArquivoJSON(arquivo) {
    const texto = await arquivo.text();
    try { return JSON.parse(texto.replace(/^﻿/, '')); }
    catch (e) { throw new Error('JSON inválido em "' + arquivo.name + '": ' + e.message); }
  }

  /**
   * Importa um pacote de período. Retorna relatório.
   * @param {object} pacote
   * @param {'mesclar'|'substituir'} modo
   */
  async function importarPacote(pacote, modo) {
    modo = modo || 'mesclar';
    const v = S().validarPacote(pacote);
    if (!v.ok) { const err = new Error('Pacote inválido'); err.validacao = v; throw err; }

    const per = pacote.periodo;
    const extr = extrairImagens(pacote.tipos);
    pacote = Object.assign({}, pacote, { tipos: extr.tipos });
    const existentePer = await DB.get('periodos', per.id);
    const existentes = await DB.porIndice('tipos', 'periodoId', per.id);
    const mapa = new Map(existentes.map((t) => [t.id, t]));
    const rel = { periodo: per.nome, modo, tiposNovos: 0, tiposAlterados: 0, tiposRemovidos: 0, datasNovas: 0, datasAlteradas: 0, variantesNovas: 0, variantesAlteradas: 0, avisos: v.avisos };

    const periodoReg = mesclarObjeto(existentePer && modo === 'mesclar' ? existentePer : {}, {
      id: per.id, nome: per.nome, inicio: per.inicio, fim: per.fim, ordem: per.ordem, descricao: per.descricao,
      aviso_metodologico: pacote.aviso_metodologico, versao_pacote: pacote.versao_pacote, versao_schema: pacote.versao_schema
    });
    periodoReg.fontes = mesclarPorChave(modo === 'mesclar' && existentePer ? existentePer.fontes : [], pacote.fontes, (f) => f.id, mesclarObjeto).lista;
    periodoReg.atualizado_em = new Date().toISOString();

    const gravar = [];
    const remover = [];
    rel.obsoletosRemovidos = 0; rel.obsoletosMantidos = 0;
    // Agrupadores antigos substituídos por fichas individuais: saem do catálogo se não tiverem
    // fotos nem registros de coleção; se tiverem, ficam marcados para você mover as fotos.
    if (Array.isArray(pacote.tipos_obsoletos) && pacote.tipos_obsoletos.length) {
      const fotos = await DB.todos('imagens');
      const cols = await DB.todos('colecao');
      const usado = (id) => fotos.some((f) => f.alvo === id || f.alvo.startsWith(id + '#')) || cols.some((c) => (c.alvo === id || c.alvo.startsWith(id + '#')) && (c.possuo || c.notas || c.estado));
      for (const id of pacote.tipos_obsoletos) {
        const t = mapa.get(id);
        if (!t || pacote.tipos.some((n) => n.id === id)) continue;
        if (usado(id)) {
          if (!t._obsoleto) { gravar.push(Object.assign(clone(t), { _obsoleto: true })); }
          rel.obsoletosMantidos++;
        } else { remover.push(id); rel.obsoletosRemovidos++; }
      }
    }
    if (modo === 'substituir') {
      existentes.forEach((t) => { if (!pacote.tipos.some((n) => n.id === t.id) && !remover.includes(t.id)) remover.push(t.id); });
      rel.tiposRemovidos = remover.length;
    }
    pacote.tipos.forEach((novo) => {
      const antigo = mapa.get(novo.id);
      if (!antigo || modo === 'substituir') {
        if (antigo) rel.tiposAlterados++; else rel.tiposNovos++;
        gravar.push(Object.assign(clone(novo), { periodoId: per.id }));
      } else {
        const m = mesclarTipo(antigo, novo, rel);
        m.periodoId = per.id;
        if (!igual(m, antigo)) rel.tiposAlterados++;
        gravar.push(m);
      }
    });

    await DB.transacao(['periodos', 'tipos'], (l) => {
      l.periodos.put(periodoReg);
      remover.forEach((id) => l.tipos.delete(id));
      gravar.forEach((t) => l.tipos.put(t));
    });
    Object.assign(rel, await gravarFotosImportadas(extr.fotos));
    await DB.registrar(modo === 'substituir' ? 'substituir' : 'mesclar', per.id,
      `${rel.tiposNovos} tipos novos, ${rel.tiposAlterados} alterados, ${rel.datasNovas} datas novas, ${rel.variantesNovas} variantes novas` +
      (extr.fotos.length ? `, ${rel.fotosNovas + rel.fotosTrocadas} fotos gravadas, ${rel.fotosPreservadas} preservadas` : ''));
    return rel;
  }

  function limparInterno(t) {
    const c = clone(t);
    CAMPOS_INTERNOS.forEach((k) => delete c[k]);
    return c;
  }

  const temImagens = (t) => !!((t.imagens && t.imagens.length) || (t.datas || []).some((d) => d.imagens && d.imagens.length) || (t.variantes || []).some((v) => v.imagens && v.imagens.length));

  /** Gera um pacote de período a partir do banco (sem fotos), válido pelo schema. */
  async function exportarPeriodo(periodoId) {
    const per = await DB.get('periodos', periodoId);
    if (!per) throw new Error('Período não encontrado: ' + periodoId);
    const tipos = (await DB.porIndice('tipos', 'periodoId', periodoId)).map(limparInterno);
    const pacote = {
      formato: S().FORMATO,
      versao_schema: tipos.some(temImagens) ? '1.1.0' : (per.versao_schema || '1.0.0'),
      versao_pacote: per.versao_pacote || undefined,
      gerado_em: new Date().toISOString().slice(0, 10),
      periodo: { id: per.id, nome: per.nome, inicio: per.inicio, fim: per.fim },
      aviso_metodologico: per.aviso_metodologico || undefined,
      fontes: per.fontes || [],
      tipos
    };
    if (per.ordem !== undefined) pacote.periodo.ordem = per.ordem;
    if (per.descricao) pacote.periodo.descricao = per.descricao;
    return JSON.parse(JSON.stringify(pacote)); // remove undefined
  }

  /** Backup completo: períodos, tipos, coleção e fotos (em base64). */
  async function backupCompleto() {
    const imagens = [];
    for (const r of await DB.todos('imagens')) {
      imagens.push({ id: r.id, alvo: r.alvo, lado: r.lado, nome: r.nome, tipoMime: r.tipoMime, criado_em: r.criado_em, credito: r.credito || undefined, dataUrl: await Imagens.blobParaDataURL(r.blob) });
    }
    return {
      formato: 'catalogo-numismatico-br/backup',
      versao: 1,
      gerado_em: new Date().toISOString(),
      periodos: await DB.todos('periodos'),
      tipos: await DB.todos('tipos'),
      colecao: await DB.todos('colecao'),
      imagens
    };
  }

  async function restaurarBackup(b) {
    if (!b || b.formato !== 'catalogo-numismatico-br/backup') throw new Error('Arquivo não é um backup deste catálogo.');
    const imgs = [];
    for (const i of b.imagens || []) imgs.push({ id: i.id, alvo: i.alvo, lado: i.lado, nome: i.nome, tipoMime: i.tipoMime, criado_em: i.criado_em, credito: i.credito || undefined, blob: await Imagens.dataURLParaBlob(i.dataUrl) });
    await DB.transacao(['periodos', 'tipos', 'colecao', 'imagens'], (l) => {
      ['periodos', 'tipos', 'colecao', 'imagens'].forEach((n) => l[n].clear());
      (b.periodos || []).forEach((x) => l.periodos.put(x));
      (b.tipos || []).forEach((x) => l.tipos.put(x));
      (b.colecao || []).forEach((x) => l.colecao.put(x));
      imgs.forEach((x) => l.imagens.put(x));
    });
    await DB.registrar('restaurar-backup', null, `${(b.tipos || []).length} tipos, ${imgs.length} fotos`);
    return { periodos: (b.periodos || []).length, tipos: (b.tipos || []).length, imagens: imgs.length };
  }

  async function removerPeriodo(periodoId) {
    const tipos = await DB.porIndice('tipos', 'periodoId', periodoId);
    await DB.transacao(['periodos', 'tipos'], (l) => { l.periodos.delete(periodoId); tipos.forEach((t) => l.tipos.delete(t.id)); });
    await DB.registrar('remover-periodo', periodoId, `${tipos.length} tipos removidos (fotos mantidas)`);
  }

  /** Salva um Tipo editado à mão (valida como pacote de 1 Tipo antes). */
  async function salvarTipoEditado(periodoId, tipo) {
    const per = await DB.get('periodos', periodoId);
    const teste = { formato: S().FORMATO, versao_schema: '1.0.0', periodo: { id: per.id, nome: per.nome, inicio: per.inicio, fim: per.fim }, fontes: per.fontes || [], tipos: [tipo] };
    const v = S().validarPacote(teste);
    if (!v.ok) { const err = new Error('Tipo inválido'); err.validacao = v; throw err; }
    await DB.put('tipos', Object.assign(clone(tipo), { periodoId, _local: { editado_em: new Date().toISOString() } }));
    await DB.registrar('editar-tipo', periodoId, tipo.id);
    return v;
  }

  function baixarJSON(obj, nome) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  window.Dados = { extrairImagens, gravarFotosImportadas, lerArquivoJSON, importarPacote, exportarPeriodo, backupCompleto, restaurarBackup, removerPeriodo, salvarTipoEditado, baixarJSON, _mesclarTipo: mesclarTipo };
})();
