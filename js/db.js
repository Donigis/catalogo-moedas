/* db.js — camada fina sobre IndexedDB (funciona no navegador e no Electron, offline).
 *
 * Stores:
 *   periodos  {id, nome, inicio, fim, ordem, descricao, aviso_metodologico, fontes, versao_pacote, atualizado_em}
 *   tipos     {...tipo do pacote, periodoId}               índice: periodoId
 *   imagens   {id:"<alvo>|<lado>", alvo, lado, blob, tipoMime, nome, criado_em}   índice: alvo
 *   colecao   {alvo, possuo, estado, notas, atualizado_em}  (dados pessoais — a mesclagem nunca toca)
 *   historico {id auto, quando, periodoId, acao, resumo}
 *
 * "alvo" identifica onde a foto/nota está presa:
 *   "<tipoId>"                      → o Tipo
 *   "<tipoId>#data:<chaveData>"     → uma data (ano + letra)
 *   "<tipoId>#var:<varianteId>"     → uma variante/erro
 */
(function () {
  'use strict';
  const NOME = 'catalogo-numismatico-br';
  const VERSAO = 1;
  let conexao = null;

  function abrir() {
    if (conexao) return Promise.resolve(conexao);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(NOME, VERSAO);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('periodos')) db.createObjectStore('periodos', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('tipos')) {
          db.createObjectStore('tipos', { keyPath: 'id' }).createIndex('periodoId', 'periodoId');
        }
        if (!db.objectStoreNames.contains('imagens')) {
          db.createObjectStore('imagens', { keyPath: 'id' }).createIndex('alvo', 'alvo');
        }
        if (!db.objectStoreNames.contains('colecao')) db.createObjectStore('colecao', { keyPath: 'alvo' });
        if (!db.objectStoreNames.contains('historico')) db.createObjectStore('historico', { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = () => { conexao = req.result; resolve(conexao); };
      req.onerror = () => reject(req.error);
    });
  }

  function promessa(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function loja(nome, modo) {
    const db = await abrir();
    return db.transaction(nome, modo || 'readonly').objectStore(nome);
  }

  /** Executa várias operações numa única transação (tudo ou nada). */
  async function transacao(nomes, fn) {
    const db = await abrir();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(nomes, 'readwrite');
      let resultado;
      tx.oncomplete = () => resolve(resultado);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transação abortada'));
      const lojas = {};
      nomes.forEach((n) => { lojas[n] = tx.objectStore(n); });
      try { resultado = fn(lojas); } catch (e) { tx.abort(); reject(e); }
    });
  }

  const DB = {
    abrir,
    transacao,
    async get(nome, chave) { return promessa((await loja(nome)).get(chave)); },
    async put(nome, valor) { return promessa((await loja(nome, 'readwrite')).put(valor)); },
    async del(nome, chave) { return promessa((await loja(nome, 'readwrite')).delete(chave)); },
    async todos(nome) { return promessa((await loja(nome)).getAll()); },
    async porIndice(nome, indice, valor) { return promessa((await loja(nome)).index(indice).getAll(valor)); },
    async limpar(nome) { return promessa((await loja(nome, 'readwrite')).clear()); },
    async contar(nome) { return promessa((await loja(nome)).count()); },
    async registrar(acao, periodoId, resumo) {
      return DB.put('historico', { quando: new Date().toISOString(), acao, periodoId: periodoId || null, resumo: resumo || '' });
    },
    async apagarTudo() {
      for (const n of ['periodos', 'tipos', 'imagens', 'colecao', 'historico']) await DB.limpar(n);
    }
  };

  window.DB = DB;
})();
