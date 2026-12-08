/* apk-nativo.js — só age dentro do APK (Capacitor): leitor de QR nativo e salvar arquivos no celular. No navegador não faz nada. */
(function () {
  'use strict';
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform() || !window.Ponte) return;
  const P = C.Plugins || {};

  Ponte.registrarLeitorQR(async () => {
    const B = P.BarcodeScanner;
    if (!B) throw new Error('Leitor de QR Code não está disponível neste aplicativo.');
    const perm = await B.requestPermissions();
    if (perm.camera !== 'granted' && perm.camera !== 'limited') throw new Error('Permita o uso da câmera para ler o QR Code.');
    try {
      const mod = await B.isGoogleBarcodeScannerModuleAvailable();
      if (!mod.available) await B.installGoogleBarcodeScannerModule();
    } catch (e) { /* aparelhos sem Google Play Services tentam seguir mesmo assim */ }
    const r = await B.scan({ formats: ['QR_CODE'] });
    if (!r.barcodes || !r.barcodes.length) throw new Error('Nenhum QR Code foi lido.');
    return r.barcodes[0].rawValue;
  });

  /* WebView não baixa blobs de forma confiável: grava em Documentos/Catálogo Numismático. */
  Ponte.salvarBlob = async (blob, nome) => {
    const F = P.Filesystem;
    if (!F) throw new Error('Gravação de arquivos indisponível.');
    const dados = await new Promise((res, rej) => { const l = new FileReader(); l.onload = () => res(String(l.result).split(',')[1]); l.onerror = () => rej(l.error); l.readAsDataURL(blob); });
    const caminho = 'Catalogo Numismatico/' + nome.replace(/[\\/:*?"<>|]/g, '_');
    await F.writeFile({ path: caminho, data: dados, directory: 'DOCUMENTS', recursive: true });
    return 'Documentos/' + caminho;
  };
})();
