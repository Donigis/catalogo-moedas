/* preload.js — ponte segura (contextIsolation) entre a janela do catálogo e o processo principal.
 * Expõe apenas `window.ponteNativa`: a janela NÃO ganha acesso ao Node nem ao sistema de arquivos.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ponteNativa', {
  versao: 1,
  iniciar: (porta) => ipcRenderer.invoke('ponte:iniciar', porta),
  parar: () => ipcRenderer.invoke('ponte:parar'),
  estado: () => ipcRenderer.invoke('ponte:estado'),
  novoCodigo: () => ipcRenderer.invoke('ponte:novo-codigo'),
  listar: (qual) => ipcRenderer.invoke('ponte:listar', qual),
  abrirPasta: (qual) => ipcRenderer.invoke('ponte:abrir-pasta', qual),
  abrirArquivo: (qual, nome) => ipcRenderer.invoke('ponte:abrir-arquivo', qual, nome),
  lerTexto: (qual, nome) => ipcRenderer.invoke('ponte:ler-texto', qual, nome),
  remover: (qual, nome) => ipcRenderer.invoke('ponte:remover', qual, nome),
  enviarArquivos: () => ipcRenderer.invoke('ponte:enviar-arquivos'),
  /** O servidor pede dados ao catálogo (IndexedDB mora nesta janela). */
  aoRequisicao: (cb) => { ipcRenderer.on('ponte:requisicao', (_e, msg) => cb(msg)); },
  responder: (id, erro, resultado) => ipcRenderer.send('ponte:resposta', { id, erro, resultado }),
  aoEvento: (cb) => { ipcRenderer.on('ponte:evento', (_e, ev) => cb(ev)); }
});
