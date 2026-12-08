/* ponte.js — núcleo da "Ponte" PC ↔ celular.
 *
 * Dois papéis, o mesmo código:
 *  • SERVIDOR (aplicativo de computador/Electron): o processo principal hospeda o servidor HTTP e, quando o
 *    celular pede algo, pergunta a esta janela (que tem o IndexedDB) através de `Ponte.operacoes`.
 *  • CLIENTE (celular: navegador aberto pelo QR Code, ou o APK Android): `Ponte.cliente` conversa com o servidor
 *    e sincroniza catálogo, coleção, fotos e arquivos livres.
 *
 * Regras de sincronização (nunca apaga nada, em nenhum dos lados):
 *  - Período ausente num lado é copiado; Tipos ausentes são copiados; Tipo editado à mão vence o não editado.
 *  - Coleção (possuo/estado/notas/valores): vale o registro com `atualizado_em` mais recente.
 *  - Fotos: copia as que faltam; troca só por foto mais nova e nunca troca foto sua por foto de referência.
 * Contrato do protocolo (para o APK): docs/PONTE-PROTOCOLO.md
 */
(function () {
  'use strict';
  const PROTOCOLO = 1;
  const APP_ID = 'catalogo-numismatico-br';
  const CHAVE = 'ponte.cliente';

  /* ---------- utilidades ---------- */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).sort().join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).filter((k) => k !== '_local' && k !== 'periodoId' && v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  const origemDe = (reg) => (!reg.credito ? 'manual' : (reg.credito.origem || 'referencia'));
  const metaDe = (r) => ({ id: r.id, alvo: r.alvo, lado: r.lado, tipoMime: r.tipoMime || (r.blob && r.blob.type) || 'image/jpeg', nome: r.nome || null, criado_em: r.criado_em || null, tamanho: r.blob ? r.blob.size : 0, origem: origemDe(r), credito: r.credito || null });
  function podeSubstituir(atual, novo) {
    if (!atual) return true;
    const atualProprio = origemDe(atual) !== 'referencia';
    if (atualProprio && novo.origem === 'referencia') return false;
    return String(novo.criado_em || '') > String(atual.criado_em || '');
  }
  async function recarregarApp() { if (window.App && App.recarregar) { try { await App.recarregar(); } catch (e) { /* tela ainda não pronta */ } } }

  /* ---------- lado que PRODUZ dados (roda em qualquer dispositivo; no PC atende o servidor) ---------- */
  async function manifestoLocal() {
    const periodos = await DB.todos('periodos');
    const tipos = await DB.todos('tipos');
    const porPeriodo = new Map();
    tipos.forEach((t) => { if (!porPeriodo.has(t.periodoId)) porPeriodo.set(t.periodoId, []); porPeriodo.get(t.periodoId).push(t); });
    const regs = await DB.todos('imagens');
    const col = await DB.todos('colecao');
    return {
      periodos: periodos.map((p) => {
        const ts = porPeriodo.get(p.id) || [];
        return { id: p.id, nome: p.nome, versao_pacote: p.versao_pacote || null, atualizado_em: p.atualizado_em || null, nTipos: ts.length, hash: fnv(canon({ fontes: p.fontes || [], tipos: ts })) };
      }),
      colecao: col.map((c) => ({ alvo: c.alvo, atualizado_em: c.atualizado_em || null })),
      imagens: regs.map(metaDe)
    };
  }

  const operacoes = {
    async manifesto() {
      return Object.assign({ app: APP_ID, protocolo: PROTOCOLO, gerado_em: new Date().toISOString() }, await manifestoLocal());
    },
    async periodo(args) {
      const pac = await Dados.exportarPeriodo(args.id);
      const brutos = await DB.porIndice('tipos', 'periodoId', args.id);
      const ed = new Map(brutos.map((t) => [t.id, t._local && t._local.editado_em]));
      pac.tipos.forEach((t) => { const e = ed.get(t.id); if (e) t._editado_em = e; });
      return pac;
    },
    async importarPeriodo(args) {
      const pacote = args.pacote;
      (pacote.tipos || []).forEach((t) => { delete t._editado_em; });
      const r = await Dados.importarPacote(pacote, 'mesclar');
      await recarregarApp();
      return r;
    },
    async colecao() { return DB.todos('colecao'); },
    async mesclarColecao(args) {
      let aplicados = 0;
      for (const it of args.lista || []) {
        if (!it || !it.alvo) continue;
        const atual = await DB.get('colecao', it.alvo);
        if (!atual || String(it.atualizado_em || '') > String(atual.atualizado_em || '')) { await DB.put('colecao', it); aplicados++; }
      }
      if (aplicados) await recarregarApp();
      return { aplicados };
    },
    async imagem(args) {
      const r = await DB.get('imagens', args.id);
      if (!r) return null;
      return { meta: metaDe(r), bytes: new Uint8Array(await r.blob.arrayBuffer()) };
    },
    async gravarImagem(args) {
      const meta = args.meta || {};
      const id = args.id;
      if (!meta.alvo || !Imagens.LADOS[meta.lado] || id !== meta.alvo + '|' + meta.lado) return { gravada: false, motivo: 'metadados inválidos' };
      const atual = await DB.get('imagens', id);
      if (atual && !podeSubstituir(atual, { origem: meta.origem || (meta.credito && meta.credito.origem) || 'manual', criado_em: meta.criado_em })) return { gravada: false, motivo: 'preservada' };
      const blob = new Blob([args.bytes], { type: meta.tipoMime || 'image/jpeg' });
      await Imagens.gravarRegistro({ id, alvo: meta.alvo, lado: meta.lado, blob, tipoMime: blob.type, nome: meta.nome || id, criado_em: meta.criado_em || new Date().toISOString(), credito: meta.credito || undefined });
      return { gravada: true };
    }
  };

  /* ---------- diferenças entre dois períodos (por Tipo) ---------- */
  function diffPeriodo(local, remoto) {
    const mapL = new Map(local.tipos.map((t) => [t.id, t]));
    const mapR = new Map(remoto.tipos.map((t) => [t.id, t]));
    const h = (t) => { const c = Object.assign({}, t); delete c._editado_em; return fnv(canon(c)); };
    const baixar = [], enviar = [];
    let divergentes = 0;
    mapR.forEach((tr, id) => {
      const tl = mapL.get(id);
      if (!tl) { baixar.push(tr); return; }
      if (h(tl) === h(tr)) return;
      const el = tl._editado_em || '', er = tr._editado_em || '';
      if (er > el) baixar.push(tr); else if (el > er) enviar.push(tl); else divergentes++;
    });
    mapL.forEach((tl, id) => { if (!mapR.has(id)) enviar.push(tl); });
    return { baixar, enviar, divergentes };
  }
  function subPacote(base, tipos) {
    return { formato: base.formato, versao_schema: base.versao_schema, versao_pacote: base.versao_pacote, gerado_em: base.gerado_em, periodo: base.periodo, aviso_metodologico: base.aviso_metodologico, fontes: base.fontes || [], tipos: tipos.map((t) => { const c = JSON.parse(JSON.stringify(t)); delete c._editado_em; return c; }) };
  }

  /* ---------- lado CLIENTE (celular) ---------- */
  function lerCfg() { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (e) { return null; } }
  function gravarCfg(c) { localStorage.setItem(CHAVE, JSON.stringify(c)); }
  function novoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function nomeDoDispositivo() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) { const m = ua.match(/;\s*([^;)]+)\s+Build/i); return m ? m[1].trim().slice(0, 40) : 'Celular Android'; }
    if (/iPhone|iPad/i.test(ua)) return 'iPhone/iPad';
    return 'Navegador';
  }

  /** Aceita o link do QR (http://ip:porta/?ponte=CODIGO) ou "ip:porta" (o código vem do 2º argumento). */
  function interpretarLink(texto, codigo) {
    const t = String(texto || '').trim();
    if (!t) throw new Error('Informe o link do QR ou o endereço do computador.');
    let u;
    try { u = new URL(/^https?:\/\//i.test(t) ? t : 'http://' + t); } catch (e) { throw new Error('Endereço inválido.'); }
    const token = u.searchParams.get('ponte') || String(codigo || '').trim();
    if (!token) throw new Error('Falta o código de pareamento (aparece no computador, abaixo do QR Code).');
    return { base: u.origin, token };
  }

  const cliente = {
    _abort: null,
    configurado() { const c = lerCfg(); return !!(c && c.base && c.token); },
    cfg() { return lerCfg(); },
    desconectar() { localStorage.removeItem(CHAVE); },
    /** Se a página foi aberta pelo QR (…/?ponte=CODIGO) guarda a conexão e limpa o endereço. */
    adotarLinkDaURL() {
      try {
        if (!/^https?:$/.test(location.protocol) || window.ponteNativa) return false;
        const u = new URL(location.href);
        const token = u.searchParams.get('ponte');
        if (!token) return false;
        const antiga = lerCfg() || {};
        gravarCfg({ base: location.origin, token, dispositivoId: antiga.dispositivoId || novoId(), nome: antiga.nome || nomeDoDispositivo(), computador: antiga.computador || null, ultimaSync: antiga.ultimaSync || null });
        u.searchParams.delete('ponte');
        history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
        return true;
      } catch (e) { return false; }
    },
    cab(extra) {
      const c = lerCfg();
      return Object.assign({ 'X-Ponte-Token': c.token, 'X-Dispositivo': c.dispositivoId, 'X-Dispositivo-Nome': encodeURIComponent(c.nome || 'Celular') }, extra || {});
    },
    async req(caminho, opcoes, tipo) {
      const c = lerCfg();
      if (!c) throw new Error('Não conectado ao computador.');
      let r;
      try {
        r = await fetch(c.base + '/api/' + caminho, Object.assign({ headers: this.cab(), signal: this._abort && this._abort.signal }, opcoes || {}, { headers: this.cab((opcoes || {}).headers) }));
      } catch (e) {
        if (e.name === 'AbortError') throw new Error('Cancelado.');
        throw new Error('Não foi possível falar com o computador. Confira se o celular está na mesma rede Wi-Fi e se a ponte está ligada.');
      }
      if (!r.ok) {
        let msg = 'Erro ' + r.status;
        try { const j = await r.json(); msg = j.erro || msg; } catch (e) { /* sem corpo */ }
        throw new Error(msg);
      }
      if (tipo === 'bruto') return r;
      return r.json();
    },
    /** Testa o endereço e o código; guarda a conexão. */
    async conectar(link, codigo) {
      const { base, token } = interpretarLink(link, codigo);
      let info;
      try { info = await (await fetch(base + '/api/info')).json(); }
      catch (e) { throw new Error('Não encontrei o computador em ' + base + '. Verifique o Wi-Fi e se a ponte está ligada no aplicativo.'); }
      if (info.app !== APP_ID) throw new Error('Esse endereço não é o Catálogo Numismático.');
      if (info.protocolo > PROTOCOLO) throw new Error('O aplicativo do computador é mais novo. Atualize este aplicativo.');
      const antiga = lerCfg() || {};
      gravarCfg({ base, token, dispositivoId: antiga.dispositivoId || novoId(), nome: antiga.nome || nomeDoDispositivo(), computador: info.computador, ultimaSync: antiga.ultimaSync || null });
      const r = await this.req('parear', { method: 'POST' });
      const c = lerCfg(); c.computador = r.computador || info.computador; gravarCfg(c);
      return c;
    },
    async ping() { const c = lerCfg(); if (!c) return false; try { const j = await (await fetch(c.base + '/api/info', { cache: 'no-store' })).json(); return j.app === APP_ID; } catch (e) { return false; } },
    cancelar() { if (this._abort) this._abort.abort(); },

    urlArquivo(nome) { const c = lerCfg(); return c.base + '/api/arquivos/saida/' + encodeURIComponent(nome) + '?t=' + encodeURIComponent(c.token); },
    async listarDoPC() { return (await this.req('arquivos/saida')).arquivos; },
    async baixarArquivo(nome) { return (await this.req('arquivos/saida/' + encodeURIComponent(nome), null, 'bruto')).blob(); },

    /** Envia um arquivo qualquer para a pasta "Do celular" no computador (com barra de progresso). */
    enviarArquivo(arquivo, aoProgresso) {
      const c = lerCfg();
      return new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('POST', c.base + '/api/arquivos/entrada');
        const h = this.cab({ 'X-Nome-Arquivo': encodeURIComponent(arquivo.name || 'arquivo'), 'Content-Type': 'application/octet-stream' });
        Object.keys(h).forEach((k) => x.setRequestHeader(k, h[k]));
        x.upload.onprogress = (e) => { if (aoProgresso && e.lengthComputable) aoProgresso(e.loaded, e.total); };
        x.onerror = () => reject(new Error('Falha de rede ao enviar "' + arquivo.name + '".'));
        x.onabort = () => reject(new Error('Cancelado.'));
        x.onload = () => {
          let j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* ignora */ }
          if (x.status >= 200 && x.status < 300 && j.ok) resolve(j); else reject(new Error(j.erro || ('Erro ' + x.status)));
        };
        x._ponte = true; this._xhr = x;
        x.send(arquivo);
      });
    },

    /**
     * Sincroniza com o computador.
     * @param {{direcao?: 'ambos'|'baixar'|'enviar', catalogo?: boolean, colecao?: boolean, fotos?: boolean}} op
     * @param {(p:{etapa:string, mensagem:string, feito?:number, total?:number})=>void} progresso
     */
    async sincronizar(op, progresso) {
      op = Object.assign({ direcao: 'ambos', catalogo: true, colecao: true, fotos: true }, op || {});
      const say = (etapa, mensagem, feito, total) => { if (progresso) progresso({ etapa, mensagem, feito, total }); };
      const baixa = op.direcao !== 'enviar', envia = op.direcao !== 'baixar';
      this._abort = new AbortController();
      const rel = { catalogo: { tiposBaixados: 0, tiposEnviados: 0, periodosNovos: 0, divergentes: 0 }, colecao: { baixados: 0, enviados: 0 }, fotos: { baixadas: 0, enviadas: 0, preservadas: 0, falhas: 0 } };

      say('manifesto', 'Conferindo o que há no computador…');
      const remoto = (await this.req('manifesto')).manifesto;
      const local = await manifestoLocal();

      /* catálogo */
      if (op.catalogo) {
        const lista = remoto.periodos.concat(local.periodos.filter((p) => !remoto.periodos.some((r) => r.id === p.id)));
        let k = 0;
        for (const pr of lista) {
          say('catalogo', 'Catálogo: ' + (pr.nome || pr.id), k++, lista.length);
          const pl = local.periodos.find((x) => x.id === pr.id);
          const rm = remoto.periodos.find((x) => x.id === pr.id);
          if (pl && rm && pl.hash === rm.hash) continue;
          if (!pl && baixa) {
            const pac = (await this.req('periodo/' + encodeURIComponent(pr.id))).pacote;
            const r = await operacoes.importarPeriodo({ pacote: pac });
            rel.catalogo.periodosNovos++; rel.catalogo.tiposBaixados += r.tiposNovos || 0;
          } else if (!rm && envia) {
            const pac = await operacoes.periodo({ id: pr.id });
            await this.req('periodo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(subPacote(pac, pac.tipos)) });
            rel.catalogo.tiposEnviados += pac.tipos.length;
          } else if (pl && rm) {
            const pacR = (await this.req('periodo/' + encodeURIComponent(pr.id))).pacote;
            const pacL = await operacoes.periodo({ id: pr.id });
            const d = diffPeriodo(pacL, pacR);
            rel.catalogo.divergentes += d.divergentes;
            if (baixa && d.baixar.length) { await operacoes.importarPeriodo({ pacote: subPacote(pacR, d.baixar) }); rel.catalogo.tiposBaixados += d.baixar.length; }
            if (envia && d.enviar.length) { await this.req('periodo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(subPacote(pacL, d.enviar)) }); rel.catalogo.tiposEnviados += d.enviar.length; }
          }
        }
      }

      /* coleção */
      if (op.colecao) {
        say('colecao', 'Sincronizando a coleção…');
        const lr = new Map(remoto.colecao.map((c) => [c.alvo, c]));
        const ll = new Map(local.colecao.map((c) => [c.alvo, c]));
        if (baixa) {
          const querer = remoto.colecao.filter((c) => !ll.has(c.alvo) || String(c.atualizado_em || '') > String(ll.get(c.alvo).atualizado_em || ''));
          if (querer.length) {
            const todos = (await this.req('colecao')).colecao;
            const sel = new Set(querer.map((c) => c.alvo));
            const r = await operacoes.mesclarColecao({ lista: todos.filter((c) => sel.has(c.alvo)) });
            rel.colecao.baixados = r.aplicados;
          }
        }
        if (envia) {
          const lista = (await operacoes.colecao()).filter((c) => !lr.has(c.alvo) || String(c.atualizado_em || '') > String(lr.get(c.alvo).atualizado_em || ''));
          if (lista.length) { const r = await this.req('colecao', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lista) }); rel.colecao.enviados = r.relatorio.aplicados; }
        }
      }

      /* fotos */
      if (op.fotos) {
        const mr = new Map(remoto.imagens.map((i) => [i.id, i]));
        const ml = new Map(local.imagens.map((i) => [i.id, i]));
        const descer = baixa ? remoto.imagens.filter((r) => podeSubstituir(ml.get(r.id), r)) : [];
        const subir = envia ? local.imagens.filter((l) => podeSubstituir(mr.get(l.id), l)) : [];
        const total = descer.length + subir.length;
        let feitas = 0;
        const fila = [];
        descer.forEach((m) => fila.push(async () => {
          const r = await this.req('imagem/' + encodeURIComponent(m.id), null, 'bruto');
          const bytes = new Uint8Array(await r.arrayBuffer());
          const g = await operacoes.gravarImagem({ id: m.id, meta: m, bytes });
          if (g.gravada) rel.fotos.baixadas++; else rel.fotos.preservadas++;
        }));
        subir.forEach((m) => fila.push(async () => {
          const x = await operacoes.imagem({ id: m.id });
          if (!x) return;
          const r = await this.req('imagem/' + encodeURIComponent(m.id), { method: 'PUT', headers: { 'X-Imagem-Meta': btoa(unescape(encodeURIComponent(JSON.stringify(x.meta)))), 'Content-Type': 'application/octet-stream' }, body: x.bytes });
          if (r.relatorio && r.relatorio.gravada) rel.fotos.enviadas++; else rel.fotos.preservadas++;
        }));
        let i = 0;
        const trabalhador = async () => {
          while (i < fila.length) {
            const meu = fila[i++];
            try { await meu(); } catch (e) { if (/Cancelado/.test(e.message)) throw e; rel.fotos.falhas++; }
            say('fotos', 'Fotos: ' + (++feitas) + ' de ' + total, feitas, total);
          }
        };
        if (total) { say('fotos', 'Fotos: 0 de ' + total, 0, total); await Promise.all([trabalhador(), trabalhador(), trabalhador()]); }
      }

      const c = lerCfg(); if (c) { c.ultimaSync = new Date().toISOString(); gravarCfg(c); }
      if (window.App && App.recarregar) await recarregarApp();
      say('fim', 'Pronto.');
      this._abort = null;
      return rel;
    }
  };

  /* ---------- lado SERVIDOR no aplicativo de computador ---------- */
  const servidor = {
    ativo() { return !!window.ponteNativa; },
    ligar(aoEvento) {
      if (!window.ponteNativa) return false;
      ponteNativa.aoRequisicao(async (msg) => {
        try {
          const fn = operacoes[msg.op];
          if (!fn) throw new Error('Operação desconhecida: ' + msg.op);
          ponteNativa.responder(msg.id, null, await fn(msg.args || {}));
        } catch (e) { ponteNativa.responder(msg.id, String((e && e.message) || e), null); }
      });
      ponteNativa.aoEvento((ev) => { if (aoEvento) aoEvento(ev); });
      return true;
    }
  };

  /** Leitor de QR plugável: o APK registra aqui o leitor nativo; no navegador usa BarcodeDetector quando existe. */
  let leitorQR = null;
  async function lerQRCamera() {
    if (leitorQR) return leitorQR();
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Este aparelho/navegador não lê QR Code por aqui. Aponte a câmera do celular para o QR do computador, ou digite o endereço e o código.');
    }
    const det = new BarcodeDetector({ formats: ['qr_code'] });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const v = document.createElement('video'); v.srcObject = stream; v.setAttribute('playsinline', ''); await v.play();
    try {
      for (let i = 0; i < 600; i++) {
        const achados = await det.detect(v);
        if (achados.length && achados[0].rawValue) return achados[0].rawValue;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error('Nenhum QR Code foi lido.');
    } finally { stream.getTracks().forEach((t) => t.stop()); }
  }

  window.Ponte = {
    PROTOCOLO, operacoes, cliente, servidor, interpretarLink, lerQRCamera,
    registrarLeitorQR(fn) { leitorQR = fn; },
    _internos: { canon, fnv, diffPeriodo, podeSubstituir, manifestoLocal }
  };
})();
