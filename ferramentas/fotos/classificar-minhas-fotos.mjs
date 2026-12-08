#!/usr/bin/env node
/* classificar-minhas-fotos.mjs — a IA identifica as fotos das SUAS moedas e liga cada uma ao lugar certo do catálogo.
 *
 * Para cada foto da pasta:
 *   1. a IA descreve a(s) moeda(s) da foto (até 2: anverso e reverso lado a lado), lê legenda, data, valor
 *      e marca o retângulo de cada uma;
 *   2. o script separa os Tipos mais prováveis do seu catálogo (por ano, valor, país, metal e legenda);
 *   3. a IA escolhe o Tipo, a data (ano + letra) e, se aparecer, a variante/erro;
 *   4. a moeda é recortada e gravada em fotos-ia/minhas/ (ou fotos-ia/revisar/ se a confiança for baixa).
 *
 * Uso (na pasta do catálogo):
 *   node ferramentas/fotos/classificar-minhas-fotos.mjs --backup backup-catalogo.json --pasta "C:\Fotos\moedas" [--limite 5]
 * Opções: --saida pasta · --periodo id · --refazer · --aceitar-baixa · --sem-possuo · --modelo · --esforco
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  lerArgs, carregarCatalogo, filtrarTipos, pastaSaida, abrirManifesto, abrirImagem, paraClaude, recortarESalvar,
  hashArquivo, perguntarJSON, resumoUso, descreverTipo, semAcento, Schema, explicarErro, ehErroFatal, nomeArquivoSeguro, nomeModelo
} from './lib.mjs';

const args = lerArgs();
const EXT = /\.(jpe?g|png|webp|tiff?|avif|heic|heif)$/i;
const N_CANDIDATOS = Number(args.candidatos || 15);

const SISTEMA = `Você é numismata especialista em moedas que circularam no Brasil (colônia, império, república, cruzeiro, real) e nas estrangeiras que circularam aqui.
Você identifica fotos de moedas de um colecionador. Leia com atenção legendas, data, valor, marca de casa da moeda, efígie e desenho.
Para erros e variantes, só aponte o que estiver realmente visível na foto. Na dúvida, diga "baixa". Nunca invente ids.`;

/* ---------- passo 1: descrever a foto ---------- */
const CAIXA = { type: 'object', additionalProperties: false, required: ['x0', 'y0', 'x1', 'y1'], properties: { x0: { type: 'integer' }, y0: { type: 'integer' }, x1: { type: 'integer' }, y1: { type: 'integer' } } };
const TXT_OU_NULO = { anyOf: [{ type: 'string' }, { type: 'null' }] };
const SCHEMA_DESCRICAO = {
  type: 'object', additionalProperties: false, required: ['moedas', 'observacao'],
  properties: {
    moedas: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['lado', 'caixa', 'pais', 'denominacao', 'ano_gravado', 'ano_numero', 'marca_casa', 'metal_aparente', 'legendas', 'desenho', 'anomalias_visiveis'],
        properties: {
          lado: { enum: ['anverso', 'reverso', 'borda', 'indeterminado'] },
          caixa: CAIXA,
          pais: { type: 'string' },
          denominacao: { type: 'string' },
          ano_gravado: TXT_OU_NULO,
          ano_numero: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
          marca_casa: TXT_OU_NULO,
          metal_aparente: { type: 'string' },
          legendas: { type: 'array', items: { type: 'string' } },
          desenho: { type: 'string' },
          anomalias_visiveis: { type: 'string' }
        }
      }
    },
    observacao: { type: 'string' }
  }
};

async function descrever(enviada) {
  const texto = `Esta foto (${enviada.w}x${enviada.h} px) é de um colecionador. Liste as moedas visíveis (no máximo 2 — normalmente uma, ou o anverso e o reverso da mesma peça lado a lado).
Para cada moeda:
- "caixa": retângulo em pixels desta imagem (origem no canto superior esquerdo) que envolve a moeda inteira, justo.
- "lado": anverso (lado da efígie/armas/data, conforme o padrão da época) ou reverso; "indeterminado" se não der para saber.
- leia "legendas" exatamente como gravadas; "ano_gravado" como aparece (ou null), "ano_numero" se for um ano legível.
- "anomalias_visiveis": carimbos, contramarcas, cunhagem dupla, descentrada, data emendada, cunho quebrado etc., ou "nenhuma".
Se não houver moeda, devolva "moedas": [] e explique em "observacao".`;
  return perguntarJSON({ sistema: SISTEMA, imagens: [{ buf: enviada.buf, mime: enviada.mime }], texto, schema: SCHEMA_DESCRICAO, args: Object.assign({ esforco: 'low' }, args) });
}

/* ---------- pré-seleção local dos Tipos prováveis ---------- */
function palavras(s) { return semAcento(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 || /^\d+$/.test(w)); }

function pontuar(t, m) {
  let p = 0;
  const pe = t.periodo_emissao;
  if (Number.isInteger(m.ano_numero)) {
    if (t.datas.some((d) => d.ano === m.ano_numero)) p += 4;
    else if (Number.isInteger(pe.inicio) && m.ano_numero >= pe.inicio && m.ano_numero <= (pe.fim || 9999)) p += 2.5;
    else if (t.datas.some((d) => String(d.ano_texto).includes(String(m.ano_numero)))) p += 2;
    else if (Number.isInteger(pe.inicio)) p -= 3;
  }
  const denT = new Set(palavras(t.denominacoes.join(' ') + ' ' + (t.titulo || '')));
  palavras(m.denominacao).forEach((w) => { if (denT.has(w)) p += /^\d+$/.test(w) ? 2 : 1.5; });
  const paisFoto = semAcento(m.pais);
  if (/brasil|brazil/.test(paisFoto) && !t.origem.estrangeira) p += 1;
  else if (palavras(t.origem.pais).some((w) => paisFoto.includes(w))) p += 1;
  const metal = palavras(m.metal_aparente)[0];
  if (metal && semAcento(t.tecnico.metal).includes(metal)) p += 0.5;
  const texto = new Set(palavras([t.anverso, t.reverso, t.titulo, t.autoridade].join(' ')));
  let bonus = 0;
  (m.legendas || []).forEach((l) => palavras(l).forEach((w) => { if (w.length >= 4 && texto.has(w)) bonus += 0.4; }));
  p += Math.min(3, bonus);
  return p;
}

/* ---------- passo 2: escolher Tipo / data / variante ---------- */
const SCHEMA_ESCOLHA = {
  type: 'object', additionalProperties: false, required: ['tipo_id', 'data_chave', 'variante_id', 'lado', 'confianca', 'motivo'],
  properties: {
    tipo_id: TXT_OU_NULO, data_chave: TXT_OU_NULO, variante_id: TXT_OU_NULO,
    lado: { enum: ['anverso', 'reverso', 'detalhe', 'borda'] },
    confianca: { enum: ['alta', 'media', 'baixa'] },
    motivo: { type: 'string' }
  }
};

async function escolher(recorte, m, candidatos, perPorId) {
  const texto = `Leitura preliminar desta moeda: ${JSON.stringify({ pais: m.pais, denominacao: m.denominacao, ano: m.ano_gravado, marca: m.marca_casa, metal: m.metal_aparente, legendas: m.legendas, desenho: m.desenho, anomalias: m.anomalias_visiveis, lado: m.lado })}

Tipos candidatos do catálogo do colecionador:
${candidatos.map((t) => descreverTipo(t, perPorId.get(t.periodoId), { curto: true })).join('\n\n')}

Responda:
- "tipo_id": o id do Tipo que corresponde a esta moeda (mesmo desenho, liga e módulo), ou null se nenhum dos candidatos serve.
- "data_chave": a chave exata da data (ano + letra) que corresponde ao ano gravado, ou null se o ano não é legível ou não está na lista. Se o ano estiver dentro de uma faixa listada (ex.: "1653–1772 (faixa)"), use a chave da faixa.
- "variante_id": só se a foto mostrar claramente a variante/erro descrito; senão null.
- "lado": anverso ou reverso (use "detalhe" só se a foto for um close de um erro/carimbo).
- "confianca": alta (legenda e data lidas e conferidas), media (desenho confere, algum detalhe ilegível), baixa (palpite).
- "motivo": uma frase com o que confirma ou o que falta.`;
  return perguntarJSON({ sistema: SISTEMA, imagens: [{ buf: recorte, mime: 'image/jpeg' }], texto, schema: SCHEMA_ESCOLHA, args });
}

/* ---------- principal ---------- */
function listarFotos(pasta) {
  const out = [];
  for (const nome of fs.readdirSync(pasta, { withFileTypes: true })) {
    const p = path.join(pasta, nome.name);
    if (nome.isDirectory()) out.push(...listarFotos(p));
    else if (EXT.test(nome.name)) out.push(p);
  }
  return out.sort();
}

async function main() {
  if (!args.pasta) { console.log('Informe a pasta das suas fotos: --pasta "C:\\caminho\\das\\fotos"'); process.exit(1); }
  const cat = carregarCatalogo(args);
  const tipos = filtrarTipos(cat, args);
  const perPorId = new Map(cat.periodos.map((p) => [p.id, p]));
  const pasta = pastaSaida(args);
  const man = abrirManifesto(pasta);

  let fotos = listarFotos(path.resolve(args.pasta)).filter((f) => args.refazer || !man.processados.minhas[hashArquivo(f)]);
  if (args.limite) fotos = fotos.slice(0, Number(args.limite));
  console.log(`${fotos.length} foto(s) para classificar contra ${tipos.length} Tipo(s).`);

  let gravadas = 0, revisar = 0;
  for (const [n, arq] of fotos.entries()) {
    console.log(`[${n + 1}/${fotos.length}] ${path.basename(arq)}`);
    const registro = { arquivo: arq, em: new Date().toISOString(), moedas: [] };
    man.itens = man.itens.filter((i) => i.arquivo_original !== arq); // reprocessar não duplica
    try {
      const img = await abrirImagem(arq);
      const enviada = await paraClaude(img, 1400);
      const desc = await descrever(enviada);
      if (!desc) { console.log('   a IA não respondeu'); continue; }
      if (!desc.moedas.length) { console.log('   nenhuma moeda encontrada: ' + desc.observacao); registro.observacao = desc.observacao; }

      for (const [k, m] of desc.moedas.slice(0, 2).entries()) {
        // recorte para a 2ª pergunta (mais nítido e sem a outra moeda)
        const tmp = path.join(pasta, '.tmp-recorte.jpg');
        await recortarESalvar(img, enviada, m.caixa, tmp, 1400);
        const recorte = fs.readFileSync(tmp);
        fs.unlinkSync(tmp);

        const candidatos = tipos.map((t) => [t, pontuar(t, m)]).sort((a, b) => b[1] - a[1]).slice(0, N_CANDIDATOS).map((x) => x[0]);
        const e = await escolher(recorte, m, candidatos, perPorId);
        if (!e) { console.log('   a IA não respondeu na escolha'); continue; }

        // confere se os ids existem de verdade
        const t = tipos.find((x) => x.id === e.tipo_id);
        const d = t && e.data_chave ? t.datas.find((x) => Schema().chaveData(x) === e.data_chave) : null;
        const v = t && e.variante_id ? t.variantes.find((x) => x.id === e.variante_id) : null;
        let alvo = null;
        if (t) alvo = v ? t.id + '#var:' + v.id : d ? t.id + '#data:' + Schema().chaveData(d) : t.id;
        const lado = e.lado || (m.lado === 'reverso' ? 'reverso' : 'anverso');
        const ehRevisar = !t || (e.confianca === 'baixa' && !args['aceitar-baixa']);
        const base = nomeArquivoSeguro((alvo || 'nao-identificada') + '-' + lado + '-' + path.parse(arq).name + (k ? '-' + k : ''));
        const arquivo = path.join(ehRevisar ? 'revisar' : 'minhas', base + '.jpg');
        await recortarESalvar(img, enviada, m.caixa, path.join(pasta, arquivo), 1800);

        const item = {
          alvo, tipoId: t ? t.id : null, lado, origem: 'colecao', arquivo: arquivo.split(path.sep).join('/'),
          status: ehRevisar ? 'revisar' : 'aprovada', possuo: !args['sem-possuo'],
          fonte: 'Foto própria', autor: null, licenca: null, url_origem: null, arquivo_original: arq,
          leitura: { denominacao: m.denominacao, ano: m.ano_gravado, legendas: m.legendas, anomalias: m.anomalias_visiveis },
          verificacao: { por: 'IA (' + nomeModelo(args) + ')', confianca: e.confianca, motivo: e.motivo, em: new Date().toISOString().slice(0, 10) }
        };
        man.itens.push(item);
        registro.moedas.push({ alvo, lado, confianca: e.confianca });
        if (ehRevisar) revisar++; else gravadas++;
        console.log(`   ${lado}: ${t ? (t.titulo || t.id) : 'NÃO IDENTIFICADA'}${d ? ' · ' + d.ano_texto : ''}${v ? ' · variante: ' + v.titulo : ''} · confiança ${e.confianca}${ehRevisar ? ' → revisar/' : ''}`);
        console.log(`      ${e.motivo}`);
      }
      man.processados.minhas[hashArquivo(arq)] = registro;
      man.salvar();
    } catch (err) {
      console.log('   erro: ' + explicarErro(err));
      if (ehErroFatal(err)) break;
    }
  }
  console.log(`\nPronto: ${gravadas} foto(s) identificadas, ${revisar} para revisar (pasta ${path.join(pasta, 'revisar')}).\n${resumoUso()}`);
  console.log('Próximo passo: node ferramentas/fotos/montar-saida.mjs --backup <seu-backup.json>');
}

main().catch((e) => { console.error('Falhou: ' + explicarErro(e)); process.exit(1); });
