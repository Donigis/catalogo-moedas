/* electron/main.js — empacota o catálogo como aplicativo de desktop (Windows .exe) e hospeda a "Ponte" com o celular.
 * Os dados (IndexedDB) e as fotos ficam na pasta de dados do usuário:
 *   Windows: %APPDATA%\Catalogo Numismatico BR
 * Os arquivos trocados com o celular ficam em:  Documentos\Catálogo Numismático\Transferências
 */
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { criarPonte } = require('./ponte-servidor');

// Uma só instância (evita dois processos disputando o mesmo banco local).
if (!app.requestSingleInstanceLock()) app.quit();

let janela = null;
let ponte = null;

/* ---------- provedor: o servidor pergunta, a janela responde ---------- */
let proximoId = 1;
const pendentes = new Map();
function pedirAoApp(op, args) {
  return new Promise((resolve, reject) => {
    if (!janela || janela.isDestroyed()) return reject(Object.assign(new Error('A janela do catálogo está fechada.'), { codigo: 503 }));
    const id = proximoId++;
    const temp = setTimeout(() => { pendentes.delete(id); reject(Object.assign(new Error('O catálogo não respondeu a tempo.'), { codigo: 504 })); }, 55000);
    pendentes.set(id, { resolve, reject, temp });
    janela.webContents.send('ponte:requisicao', { id, op, args });
  });
}

function janelaConfiavel(e) {
  return !!(janela && !janela.isDestroyed() && e.sender === janela.webContents && String(e.senderFrame && e.senderFrame.url || '').startsWith('file://'));
}

function pastaTransferencia() {
  let docs;
  try { docs = app.getPath('documents'); } catch (e) { docs = path.join(os.homedir(), 'Documents'); }
  return path.join(docs, 'Catálogo Numismático', 'Transferências');
}

function garantirPonte() {
  if (ponte) return ponte;
  ponte = criarPonte({
    pastaTransferencia: pastaTransferencia(),
    raizApp: path.join(__dirname, '..'),
    nomeComputador: os.hostname(),
    versao: app.getVersion(),
    provedor: pedirAoApp,
    aoEvento: (ev) => { if (janela && !janela.isDestroyed()) janela.webContents.send('ponte:evento', ev); }
  });
  return ponte;
}

function registrarIPC() {
  ipcMain.on('ponte:resposta', (e, msg) => {
    if (!janelaConfiavel(e) || !msg) return;
    const p = pendentes.get(msg.id);
    if (!p) return;
    pendentes.delete(msg.id); clearTimeout(p.temp);
    if (msg.erro) p.reject(new Error(String(msg.erro))); else p.resolve(msg.resultado);
  });

  const seguro = (fn) => async (e, ...args) => { if (!janelaConfiavel(e)) throw new Error('Origem não autorizada.'); return fn(...args); };
  const qualValido = (q) => { if (q !== 'entrada' && q !== 'saida') throw new Error('Pasta inválida.'); return q; };

  ipcMain.handle('ponte:iniciar', seguro(async (porta) => garantirPonte().iniciar(porta)));
  ipcMain.handle('ponte:parar', seguro(async () => garantirPonte().parar()));
  ipcMain.handle('ponte:estado', seguro(async () => garantirPonte().estado()));
  ipcMain.handle('ponte:novo-codigo', seguro(async () => garantirPonte().novoToken()));
  ipcMain.handle('ponte:listar', seguro(async (qual) => garantirPonte().listar(qualValido(qual))));
  ipcMain.handle('ponte:abrir-pasta', seguro(async (qual) => {
    const p = garantirPonte(); fs.mkdirSync(p.pastas[qualValido(qual)], { recursive: true });
    return shell.openPath(p.pastas[qual]);
  }));
  ipcMain.handle('ponte:abrir-arquivo', seguro(async (qual, nome) => shell.openPath(garantirPonte().caminho(qualValido(qual), String(nome)))));
  ipcMain.handle('ponte:ler-texto', seguro(async (qual, nome) => {
    const c = garantirPonte().caminho(qualValido(qual), String(nome));
    const st = fs.statSync(c);
    if (st.size > 200 * 1024 * 1024) throw new Error('Arquivo grande demais para importar.');
    return fs.readFileSync(c, 'utf8');
  }));
  ipcMain.handle('ponte:remover', seguro(async (qual, nome) => { await shell.trashItem(garantirPonte().caminho(qualValido(qual), String(nome))); return true; }));
  ipcMain.handle('ponte:enviar-arquivos', seguro(async () => {
    const r = await dialog.showOpenDialog(janela, { title: 'Escolha os arquivos para enviar ao celular', properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return [];
    return garantirPonte().colocarNaSaida(r.filePaths);
  }));
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    title: 'Catálogo Numismático Brasileiro',
    backgroundColor: '#0e0c09',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  janela.loadFile(path.join(__dirname, '..', 'index.html'));

  // Links externos (fontes, Numista, BCB) abrem no navegador padrão.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janela.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  janela.on('closed', () => { janela = null; });
}

const modelo = [
  { label: 'Arquivo', submenu: [{ role: 'reload', label: 'Recarregar' }, { type: 'separator' }, { role: 'quit', label: 'Sair' }] },
  { label: 'Editar', submenu: [{ role: 'undo', label: 'Desfazer' }, { role: 'redo', label: 'Refazer' }, { type: 'separator' }, { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' }] },
  { label: 'Exibir', submenu: [{ role: 'zoomIn', label: 'Aumentar' }, { role: 'zoomOut', label: 'Diminuir' }, { role: 'resetZoom', label: 'Tamanho normal' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Tela cheia' }, { role: 'toggleDevTools', label: 'Ferramentas do desenvolvedor' }] },
  { label: 'Ajuda', submenu: [
    { label: 'Pasta de dados do aplicativo', click: () => shell.openPath(app.getPath('userData')) },
    { label: 'Pasta de transferência com o celular', click: () => { const p = garantirPonte(); fs.mkdirSync(p.pastas.entrada, { recursive: true }); shell.openPath(path.dirname(p.pastas.entrada)); } }
  ] }
];

app.whenReady().then(() => {
  registrarIPC();
  Menu.setApplicationMenu(Menu.buildFromTemplate(modelo));
  criarJanela();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) criarJanela(); });
});

app.on('second-instance', () => {
  if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); }
});

app.on('before-quit', () => { if (ponte) ponte.parar().catch(() => {}); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
