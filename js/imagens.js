/* imagens.js — fotos anexadas a Tipos, datas e variantes.
 * As fotos ficam no IndexedDB (store "imagens"), separadas dos dados do pacote:
 * reimportar ou mesclar um pacote NUNCA apaga as fotos.
 * Lados aceitos: anverso, reverso, detalhe (macro do erro/carimbo), borda.
 */
(function () {
  'use strict';
  const LADOS = { anverso: 'Anverso', reverso: 'Reverso', detalhe: 'Detalhe / macro', borda: 'Borda' };
  const LADO_MAX_PX = 1800;      // reduz fotos muito grandes para economizar espaço
  const QUALIDADE = 0.9;
  const urls = new Map();        // cache de object URLs por id

  function carregarImagem(arquivo) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(arquivo);
      const img = new Image();
      img.onload = () => { resolve({ img, url }); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Arquivo não é uma imagem legível: ' + arquivo.name)); };
      img.src = url;
    });
  }

  /** Reduz a imagem se passar de LADO_MAX_PX; PNG/WebP pequenos são mantidos como estão. */
  async function preparar(arquivo) {
    const { img, url } = await carregarImagem(arquivo);
    try {
      const maior = Math.max(img.naturalWidth, img.naturalHeight);
      if (maior <= LADO_MAX_PX) return arquivo;
      const escala = LADO_MAX_PX / maior;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * escala);
      canvas.height = Math.round(img.naturalHeight * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise((res) => canvas.toBlob((b) => res(b || arquivo), 'image/jpeg', QUALIDADE));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function salvar(alvo, lado, arquivo) {
    if (!LADOS[lado]) throw new Error('Lado inválido: ' + lado);
    const blob = await preparar(arquivo);
    const reg = {
      id: alvo + '|' + lado,
      alvo, lado, blob,
      tipoMime: blob.type || arquivo.type || 'image/jpeg',
      nome: arquivo.name || lado,
      criado_em: new Date().toISOString()
    };
    soltarUrl(reg.id);
    await DB.put('imagens', reg);
    return reg;
  }

  /** Grava um registro já pronto (usado pela importação de fotos embutidas em pacotes). */
  async function gravarRegistro(reg) {
    soltarUrl(reg.id);
    await DB.put('imagens', reg);
    return reg;
  }

  /** Texto de crédito de uma foto importada (fonte, autor, licença). */
  function textoCredito(reg) {
    const c = reg && reg.credito;
    if (!c) return '';
    const partes = [];
    if (c.origem === 'colecao') partes.push('Minha peça');
    if (c.autor) partes.push(c.autor);
    if (c.licenca) partes.push(c.licenca);
    if (c.fonte) partes.push(c.fonte);
    if (c.verificacao && c.verificacao.por) partes.push('conferida por ' + c.verificacao.por + (c.verificacao.confianca ? ' (confiança ' + c.verificacao.confianca + ')' : ''));
    return partes.join(' · ');
  }

  async function listar(alvo) {
    const regs = await DB.porIndice('imagens', 'alvo', alvo);
    const ordem = Object.keys(LADOS);
    return regs.sort((x, y) => ordem.indexOf(x.lado) - ordem.indexOf(y.lado));
  }

  /** Mapa alvo → quantidade de fotos (para os indicadores na lista). */
  async function contagemPorAlvo() {
    const mapa = new Map();
    (await DB.todos('imagens')).forEach((r) => mapa.set(r.alvo, (mapa.get(r.alvo) || 0) + 1));
    return mapa;
  }

  async function remover(id) { soltarUrl(id); return DB.del('imagens', id); }

  function url(reg) {
    if (!urls.has(reg.id)) urls.set(reg.id, URL.createObjectURL(reg.blob));
    return urls.get(reg.id);
  }
  function soltarUrl(id) { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }

  function blobParaDataURL(blob) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  }
  async function dataURLParaBlob(dataUrl) { return (await fetch(dataUrl)).blob(); }

  window.Imagens = { LADOS, salvar, gravarRegistro, textoCredito, listar, remover, url, contagemPorAlvo, blobParaDataURL, dataURLParaBlob };
})();
