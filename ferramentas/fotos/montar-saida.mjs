#!/usr/bin/env node
/* montar-saida.mjs — junta as fotos aprovadas e gera os arquivos para o app.
 *
 * Saída em fotos-ia/saida/:
 *   (a) backup-com-fotos-AAAA-MM-DD.json  → no app: Mais → Restaurar backup…   (precisa de --backup)
 *   (b) pacotes/fotos-<periodo>.json       → no app: Importar pacote (modo Mesclar)   (schema 1.1, campo "imagens")
 * E também fotos-ia/relatorio.html para você conferir tudo com as miniaturas.
 *
 * Regras (as mesmas do app):
 *   - foto que você colocou à mão no app nunca é substituída;
 *   - foto da sua peça não é trocada por foto de referência;
 *   - foto da sua peça vai para a DATA (ou variante) identificada e marca "possuo";
 *     se o Tipo ainda não tem foto, ela também vira a foto do Tipo.
 *
 * Para descartar uma foto: apague o .jpg dela na pasta fotos-ia (referencias/, minhas/ ou revisar/).
 * Para aprovar uma da pasta revisar/: mova o .jpg para minhas/ (ou referencias/), ou use --incluir-revisar.
 *
 * Uso: node ferramentas/fotos/montar-saida.mjs --backup backup-catalogo.json [--formato a|b|ambos] [--incluir-revisar]
 */
import fs from 'node:fs';
import path from 'node:path';
import { lerArgs, carregarCatalogo, pastaSaida, abrirManifesto, gravarJSON, Schema } from './lib.mjs';

const args = lerArgs();
const formato = args.formato || 'ambos';
const ORDEM_CONF = { alta: 3, media: 2, baixa: 1 };
const LADOS_OK = new Set(['anverso', 'reverso', 'detalhe', 'borda']);

function localizar(pasta, item) {
  const direto = path.join(pasta, item.arquivo);
  if (fs.existsSync(direto)) return { arq: direto, status: item.status };
  const nome = path.basename(item.arquivo);
  for (const sub of ['minhas', 'referencias']) {
    const p = path.join(pasta, sub, nome);
    if (fs.existsSync(p)) return { arq: p, status: 'aprovada' }; // movida de revisar/ para cá = aprovada
  }
  const r = path.join(pasta, 'revisar', nome);
  if (fs.existsSync(r)) return { arq: r, status: 'revisar' };
  return null;
}

function paraImagemPacote(it) {
  const im = { lado: it.lado, origem: it.origem, dataUrl: it.dataUrl, fonte: it.fonte || (it.origem === 'colecao' ? 'Foto própria' : null) };
  if (it.autor) im.autor = it.autor;
  if (it.licenca) im.licenca = it.licenca;
  if (it.url_origem) im.url_origem = it.url_origem;
  if (it.origem === 'colecao' && it.possuo) im.possuo = true;
  if (it.verificacao) im.verificacao = it.verificacao;
  return im;
}

function main() {
  const cat = carregarCatalogo(args);
  const pasta = pastaSaida(args);
  const man = abrirManifesto(pasta);
  const tiposPorId = new Map(cat.tipos.map((t) => [t.id, t]));

  // 1. itens válidos (arquivo existe, aprovado, alvo existe no catálogo)
  const validos = [];
  let descartados = 0, aRevisar = 0;
  for (const it of man.itens) {
    if (!it.alvo || !LADOS_OK.has(it.lado) || !tiposPorId.has(it.tipoId)) { descartados++; continue; }
    const loc = localizar(pasta, it);
    if (!loc) { descartados++; continue; }
    if (loc.status === 'revisar' && !args['incluir-revisar']) { aRevisar++; continue; }
    validos.push(Object.assign({}, it, { caminho: loc.arq, derivada: false }));
  }

  // 2. foto da peça também vira foto do Tipo quando o Tipo não tem nenhuma
  const temRef = new Set(validos.filter((i) => i.alvo === i.tipoId).map((i) => i.alvo + '|' + i.lado));
  for (const it of validos.slice()) {
    if (it.origem !== 'colecao' || it.alvo === it.tipoId || !['anverso', 'reverso'].includes(it.lado)) continue;
    if ((it.verificacao && it.verificacao.confianca) === 'baixa') continue;
    const chave = it.tipoId + '|' + it.lado;
    if (temRef.has(chave) || cat.imagensExistentes.has(chave)) continue;
    validos.push(Object.assign({}, it, { alvo: it.tipoId, possuo: false, derivada: true }));
    temRef.add(chave);
  }

  // 3. uma foto por alvo+lado (explícita > derivada; maior confiança; sua peça > referência; mais recente)
  const escolhidos = new Map();
  const nota = (i) => [i.derivada ? 0 : 1, ORDEM_CONF[i.verificacao && i.verificacao.confianca] || 0, i.origem === 'colecao' ? 1 : 0, (i.verificacao && i.verificacao.em) || ''];
  const melhor = (a, b) => { const x = nota(a), y = nota(b); for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] > y[k] ? a : b; return b; };
  validos.forEach((i) => { const k = i.alvo + '|' + i.lado; escolhidos.set(k, escolhidos.has(k) ? melhor(escolhidos.get(k), i) : i); });
  for (const it of escolhidos.values()) it.dataUrl = 'data:image/jpeg;base64,' + fs.readFileSync(it.caminho).toString('base64');
  console.log(`${escolhidos.size} foto(s) prontas (${aRevisar} aguardando revisão, ${descartados} descartada(s)/sem arquivo).`);

  const dirSaida = path.join(pasta, 'saida');
  const hoje = new Date().toISOString().slice(0, 10);

  // (a) backup completo com as fotos
  if (formato !== 'b') {
    if (!cat.backup) console.log('(a) pulado: informe --backup <arquivo> exportado pelo app (Mais → Backup completo).');
    else {
      const b = JSON.parse(JSON.stringify(cat.backup));
      const imgs = new Map((b.imagens || []).map((i) => [i.id, i]));
      const colecao = new Map((b.colecao || []).map((c) => [c.alvo, c]));
      let novas = 0, preservadas = 0, possuo = 0;
      for (const it of escolhidos.values()) {
        const id = it.alvo + '|' + it.lado;
        const atual = imgs.get(id);
        if (atual && (!atual.credito || (atual.credito.origem === 'colecao' && it.origem === 'referencia'))) { preservadas++; continue; }
        imgs.set(id, {
          id, alvo: it.alvo, lado: it.lado, nome: (it.fonte || 'IA') + ' — ' + it.lado, tipoMime: 'image/jpeg', criado_em: new Date().toISOString(),
          credito: { origem: it.origem, fonte: it.fonte || null, autor: it.autor || null, licenca: it.licenca || null, url_origem: it.url_origem || null, verificacao: it.verificacao || null },
          dataUrl: it.dataUrl
        });
        novas++;
        if (it.origem === 'colecao' && it.possuo) {
          const c = colecao.get(it.alvo);
          if (!c || c.possuo === undefined) { colecao.set(it.alvo, Object.assign({}, c || { alvo: it.alvo }, { possuo: true, atualizado_em: new Date().toISOString() })); possuo++; }
        }
      }
      b.imagens = [...imgs.values()];
      b.colecao = [...colecao.values()];
      b.gerado_em = new Date().toISOString();
      const arq = path.join(dirSaida, `backup-com-fotos-${hoje}.json`);
      gravarJSON(arq, b, true);
      console.log(`(a) ${arq}\n    ${novas} foto(s) gravadas, ${preservadas} preservada(s) (suas fotos manuais), ${possuo} marcada(s) como "possuo". Total no backup: ${b.imagens.length} foto(s).`);
    }
  }

  // (b) pacotes de período 1.1 com o campo "imagens"
  if (formato !== 'a') {
    const porTipo = new Map();
    for (const it of escolhidos.values()) {
      if (!porTipo.has(it.tipoId)) porTipo.set(it.tipoId, []);
      porTipo.get(it.tipoId).push(it);
    }
    const porPeriodo = new Map();
    for (const [tipoId, itens] of porTipo) {
      const t = JSON.parse(JSON.stringify(tiposPorId.get(tipoId)));
      const periodoId = t.periodoId;
      delete t.periodoId; delete t._local;
      const doAlvo = (alvo) => itens.filter((i) => i.alvo === alvo).map(paraImagemPacote);
      const ti = doAlvo(t.id); if (ti.length) t.imagens = ti;
      t.datas.forEach((d) => { const l = doAlvo(t.id + '#data:' + Schema().chaveData(d)); if (l.length) d.imagens = l; });
      t.variantes.forEach((v) => { const l = doAlvo(t.id + '#var:' + v.id); if (l.length) v.imagens = l; });
      if (!porPeriodo.has(periodoId)) porPeriodo.set(periodoId, []);
      porPeriodo.get(periodoId).push(t);
    }
    for (const [periodoId, tipos] of porPeriodo) {
      const per = cat.periodos.find((p) => p.id === periodoId);
      if (!per) { console.log('(b) período não encontrado: ' + periodoId); continue; }
      const pacote = {
        formato: Schema().FORMATO, versao_schema: '1.1.0', versao_pacote: per.versao_pacote || undefined, gerado_em: hoje,
        periodo: { id: per.id, nome: per.nome, inicio: per.inicio, fim: per.fim },
        aviso_metodologico: per.aviso_metodologico || undefined, fontes: per.fontes || [], tipos
      };
      if (per.ordem !== undefined && per.ordem !== null) pacote.periodo.ordem = per.ordem;
      if (per.descricao) pacote.periodo.descricao = per.descricao;
      const limpo = JSON.parse(JSON.stringify(pacote));
      const v = Schema().validarPacote(limpo);
      if (!v.ok) { console.log(`(b) ${periodoId}: pacote inválido — ${v.erros.slice(0, 3).join('; ')}`); continue; }
      const arq = path.join(dirSaida, 'pacotes', `fotos-${periodoId}.json`);
      gravarJSON(arq, limpo, true);
      console.log(`(b) ${arq}  (${tipos.length} Tipo(s))`);
    }
  }

  gerarRelatorio(pasta, man, tiposPorId, escolhidos);
}

/* ---------- relatório para conferência ---------- */
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function gerarRelatorio(pasta, man, tiposPorId, escolhidos) {
  const usados = new Set([...escolhidos.values()].map((i) => i.caminho));
  const linhas = man.itens.map((it) => {
    const loc = localizar(pasta, it);
    const t = tiposPorId.get(it.tipoId);
    const st = !loc ? 'descartada' : loc.status === 'revisar' ? 'revisar' : usados.has(loc.arq) ? 'usada' : 'aprovada (não usada)';
    const rel = loc ? path.relative(pasta, loc.arq).split(path.sep).join('/') : '';
    return `<tr class="${st.split(' ')[0]}"><td>${rel ? `<a href="${esc(rel)}"><img src="${esc(rel)}" loading="lazy"></a>` : '—'}</td>
<td><b>${esc(t ? (t.titulo || t.id) : 'não identificada')}</b><br><small>${esc(it.alvo || '')} · ${esc(it.lado)}</small></td>
<td>${it.origem === 'colecao' ? 'minha peça' : 'referência'}<br><small>${esc(it.fonte || '')}${it.licenca ? ' · ' + esc(it.licenca) : ''}${it.autor ? ' · ' + esc(it.autor) : ''}</small>${it.url_origem ? `<br><a href="${esc(it.url_origem)}">origem</a>` : ''}${it.arquivo_original ? `<br><small>${esc(path.basename(it.arquivo_original))}</small>` : ''}</td>
<td>${esc(it.verificacao && it.verificacao.confianca)}</td><td>${esc(it.verificacao && it.verificacao.motivo)}</td><td>${st}</td></tr>`;
  });
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Fotos da IA — conferência</title>
<style>body{font:14px system-ui,sans-serif;margin:20px;background:#f6f3ec;color:#222}table{border-collapse:collapse;width:100%;background:#fff}
td,th{border-bottom:1px solid #ddd;padding:6px;vertical-align:top;text-align:left}img{width:120px;height:120px;object-fit:contain;background:#eee;border-radius:6px}
tr.revisar{background:#fff6dc}tr.descartada{opacity:.45}tr.usada td:last-child{color:#1d7a3a;font-weight:600}</style></head><body>
<h1>Fotos encontradas e classificadas pela IA</h1>
<p>Confira cada linha. <b>Para descartar</b>: apague o arquivo .jpg (clique na miniatura para ver onde está). <b>Para aprovar uma "revisar"</b>: mova o .jpg de <code>revisar/</code> para <code>minhas/</code> ou <code>referencias/</code>. Depois rode <code>montar-saida.mjs</code> de novo.</p>
<table><thead><tr><th>Foto</th><th>Onde entra</th><th>Origem / crédito</th><th>Confiança</th><th>Por que a IA decidiu</th><th>Situação</th></tr></thead><tbody>
${linhas.join('\n')}</tbody></table></body></html>`;
  fs.writeFileSync(path.join(pasta, 'relatorio.html'), html);
  console.log('Relatório para conferir: ' + path.join(pasta, 'relatorio.html'));
}

main();
