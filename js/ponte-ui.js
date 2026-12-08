/* ponte-ui.js — janela "📱 Celular": no computador mostra o QR Code e recebe/envia arquivos;
 * no celular (navegador pelo QR ou APK) conecta, sincroniza e transfere arquivos. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const tam = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
  const toast = (m) => { const t = $('#toast'); if (!t) return; t.textContent = m; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3500); };
  let timer = null;
  const ROT = { 'dispositivo-conectado': 'Celular conectado', 'arquivo-recebido': 'Arquivo recebido', 'arquivo-baixado': 'Arquivo baixado pelo celular', 'foto-recebida': 'Foto recebida', 'dados-recebidos': 'Dados recebidos', 'ponte-iniciada': 'Ponte ligada', 'ponte-parada': 'Ponte desligada', 'novo-codigo': 'Novo código gerado' };
  const descEv = (e) => (e.mensagem || ROT[e.tipo] || e.tipo) + (e.dispositivo ? ' — ' + e.dispositivo : '') + (e.nome ? ': ' + e.nome : '') + (e.o_que ? ' (' + e.o_que + (e.detalhe ? ': ' + e.detalhe : '') + ')' : '') + ' · ' + new Date(e.quando || Date.now()).toLocaleTimeString('pt-BR');

  function dlg() {
    let d = $('#dlg-ponte');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'dlg-ponte'; d.className = 'dlg dlg-grande';
      d.innerHTML = '<header class="dlg-topo"><div><h2>📱 Ponte com o celular</h2><p class="nota" id="ponte-sub"></p></div><button class="fechar" id="ponte-fechar" aria-label="Fechar">×</button></header><div id="ponte-corpo" class="ponte-corpo"></div>';
      document.body.append(d);
      $('#ponte-fechar').onclick = () => d.close();
      d.addEventListener('close', () => { clearInterval(timer); timer = null; });
    }
    return d;
  }

  /* ================= COMPUTADOR (Electron) ================= */
  async function abrirServidor() {
    const d = dlg(); const corpo = $('#ponte-corpo');
    $('#ponte-sub').textContent = 'Celular e computador na mesma rede Wi-Fi. Leia o QR Code com o celular.';
    d.showModal();
    let est = await ponteNativa.estado();
    if (!est.rodando) est = await ponteNativa.iniciar();
    async function desenhar() {
      est = await ponteNativa.estado();
      const u = est.urls[0];
      const svg = u ? QR.svg(u.url, { escala: 6, margem: 3, nivel: 'M' }) : '';
      corpo.innerHTML =
        '<div class="ponte-topo"><div class="ponte-qr">' + (svg || '<p class="erro">Sem rede local detectada.</p>') + '</div>' +
        '<div class="ponte-info"><p><b>' + (est.rodando ? '🟢 Ponte ligada' : '🔴 Ponte desligada') + '</b> — porta ' + est.porta + '</p>' +
        '<p class="nota">No celular, abra o app (APK) e toque em <b>Ler QR Code</b>, ou aponte a câmera para o QR ao lado: o catálogo abre no navegador do celular já conectado.</p>' +
        '<p>Endereços:</p><ul class="ponte-urls">' + est.urls.map((x) => '<li><code>' + esc(x.url.replace(/\?ponte=.*/, '')) + '</code> <span class="nota">' + esc(x.interface) + (x.privado ? '' : ' (rede não privada)') + '</span></li>').join('') + '</ul>' +
        '<p>Código: <code class="ponte-codigo">' + esc(est.token) + '</code></p>' +
        '<div class="ponte-botoes"><button id="p-novo">Gerar novo código</button><button id="p-liga">' + (est.rodando ? 'Desligar' : 'Ligar') + '</button></div>' +
        '<p class="nota">Use só em Wi-Fi de confiança (casa/escritório): a conexão é HTTP, protegida por código. Gerar novo código desconecta os celulares atuais.</p></div></div>' +
        '<h3>Celulares conectados</h3><ul id="p-disp" class="ponte-lista">' + (est.dispositivos.length ? est.dispositivos.map((x) => '<li>📱 <b>' + esc(x.nome || x.id) + '</b> <span class="nota">visto ' + esc(new Date(x.ultimo || Date.now()).toLocaleTimeString('pt-BR')) + '</span></li>').join('') : '<li class="nota">Nenhum ainda.</li>') + '</ul>' +
        '<h3>Arquivos</h3><div class="ponte-botoes"><button class="primario" id="p-enviar">⬆ Enviar arquivos ao celular…</button><button id="p-pasta-in">Abrir pasta "Do celular"</button><button id="p-pasta-out">Abrir pasta "Para o celular"</button></div>' +
        '<div class="ponte-duas"><div><h4>Recebidos do celular</h4><ul id="p-entrada" class="ponte-lista"></ul></div><div><h4>Disponíveis para o celular</h4><ul id="p-saida" class="ponte-lista"></ul></div></div>' +
        '<h3>Atividade</h3><ul class="ponte-log">' + est.eventos.slice().reverse().map((e) => '<li>' + esc(descEv(e)) + '</li>').join('') + '</ul>';
      $('#p-novo').onclick = async () => { await ponteNativa.novoCodigo(); desenhar(); };
      $('#p-liga').onclick = async () => { est.rodando ? await ponteNativa.parar() : await ponteNativa.iniciar(); desenhar(); };
      $('#p-enviar').onclick = async () => { const r = await ponteNativa.enviarArquivos(); if (r && r.length) toast(r.length + ' arquivo(s) disponível(is) no celular.'); desenhar(); };
      $('#p-pasta-in').onclick = () => ponteNativa.abrirPasta('entrada');
      $('#p-pasta-out').onclick = () => ponteNativa.abrirPasta('saida');
      listas();
    }
    async function listas() {
      const mk = async (qual, ul, extra) => {
        const arr = await ponteNativa.listar(qual);
        $(ul).innerHTML = arr.length ? arr.map((a) => '<li><span>' + esc(a.nome) + ' <span class="nota">' + tam(a.tamanho) + '</span></span><span class="ponte-acoes">' +
          '<button data-q="' + qual + '" data-n="' + esc(a.nome) + '" data-a="abrir">Abrir</button>' + (extra && /\.json$/i.test(a.nome) ? '<button data-q="' + qual + '" data-n="' + esc(a.nome) + '" data-a="importar" class="primario">Importar</button>' : '') +
          '<button data-q="' + qual + '" data-n="' + esc(a.nome) + '" data-a="remover" class="perigo">×</button></span></li>').join('') : '<li class="nota">Vazio.</li>';
      };
      await mk('entrada', '#p-entrada', true); await mk('saida', '#p-saida', false);
      corpo.querySelectorAll('button[data-a]').forEach((b) => b.onclick = async () => {
        const { q, n, a } = b.dataset;
        try {
          if (a === 'abrir') await ponteNativa.abrirArquivo(q, n);
          else if (a === 'remover') { if (confirm('Remover "' + n + '" da pasta?')) { await ponteNativa.remover(q, n); listas(); } }
          else if (a === 'importar') {
            const txt = await ponteNativa.lerTexto(q, n); const pac = JSON.parse(txt);
            if (Array.isArray(pac)) throw new Error('Este JSON não é um pacote de período.');
            const r = await Dados.importarPacote(pac, 'mesclar'); await App.recarregar(); toast('Pacote importado.');
          }
        } catch (e) { toast('Erro: ' + e.message); }
      });
    }
    clearInterval(timer);
    let ultimoN = -1;
    timer = setInterval(async () => { try { const e = await ponteNativa.estado(); const n = e.dispositivos.length + e.eventos.length; if (n !== ultimoN) { ultimoN = n; desenhar(); } } catch (x) { /* ignora */ } }, 2500);
    await desenhar();
  }

  /* ================= CELULAR / APK (cliente) ================= */
  async function abrirCliente() {
    const d = dlg(); const corpo = $('#ponte-corpo'); const C = Ponte.cliente;
    $('#ponte-sub').textContent = 'Conecte ao catálogo do computador na mesma rede Wi-Fi.';
    d.showModal();
    function barra(txt, v, m) { const b = $('#c-prog'); if (!b) return; b.hidden = false; b.max = m || 1; b.value = v || 0; $('#c-status').textContent = txt || ''; }
    async function desenhar() {
      if (!C.configurado()) {
        corpo.innerHTML = '<p>Abra o catálogo no computador, clique em <b>📱 Celular</b> e leia o QR Code aqui.</p>' +
          '<div class="ponte-botoes"><button class="primario" id="c-qr">📷 Ler QR Code</button></div>' +
          '<details open><summary>Ou digite à mão</summary><label>Endereço <input id="c-link" placeholder="http://192.168.0.10:47831"></label><label>Código <input id="c-cod" autocomplete="off"></label><button id="c-ok" class="primario">Conectar</button></details><p id="c-erro" class="erro"></p>';
        const tentar = async (link, cod) => { try { await C.conectar(link, cod); toast('Conectado ao computador.'); desenhar(); } catch (e) { $('#c-erro').textContent = e.message; } };
        $('#c-qr').onclick = async () => { try { await tentar(await Ponte.lerQRCamera()); } catch (e) { $('#c-erro').textContent = e.message; } };
        $('#c-ok').onclick = () => tentar($('#c-link').value.trim(), $('#c-cod').value.trim());
        return;
      }
      const c = C.cfg(); const vivo = await C.ping();
      corpo.innerHTML = '<p><b>' + (vivo ? '🟢 Conectado' : '🟠 Computador não encontrado') + '</b> — ' + esc(c.computador || c.base) + ' <span class="nota">' + esc(c.base) + '</span></p>' +
        (c.ultimaSync ? '<p class="nota">Última sincronização: ' + esc(new Date(c.ultimaSync).toLocaleString('pt-BR')) + '</p>' : '') +
        '<h3>Sincronizar</h3><div class="ponte-opcoes"><label class="chk"><input type="checkbox" id="o-cat" checked> Catálogo</label><label class="chk"><input type="checkbox" id="o-col" checked> Minha coleção</label><label class="chk"><input type="checkbox" id="o-fot" checked> Fotos</label></div>' +
        '<div class="ponte-botoes"><button class="primario" id="c-amb">⇅ Sincronizar (ambos)</button><button id="c-bx">⬇ Só baixar do PC</button><button id="c-up">⬆ Só enviar ao PC</button></div>' +
        '<p class="nota">Nada é apagado em nenhum dos lados; conflitos seguem a regra do mais recente e suas fotos nunca são trocadas por fotos de referência.</p>' +
        '<h3>Arquivos</h3><div class="ponte-botoes"><button id="c-env">⬆ Enviar arquivos ao PC…</button><button id="c-cam">📷 Fotografar e enviar</button><button id="c-lst">⬇ Ver arquivos do PC</button></div>' +
        '<input type="file" id="c-arq" multiple hidden><input type="file" id="c-foto" accept="image/*" capture="environment" hidden>' +
        '<div class="ponte-prog"><progress id="c-prog" hidden></progress> <span id="c-status" class="nota"></span> <button id="c-cancel" class="perigo" hidden>Cancelar</button></div>' +
        '<ul id="c-lista" class="ponte-lista"></ul><div class="ponte-botoes"><button id="c-desc" class="link">Desconectar</button></div><p id="c-erro" class="erro"></p>';
      const sync = async (direcao) => {
        $('#c-cancel').hidden = false; $('#c-erro').textContent = '';
        try {
          const r = await C.sincronizar({ direcao, catalogo: $('#o-cat').checked, colecao: $('#o-col').checked, fotos: $('#o-fot').checked }, (p) => barra(p.mensagem, p.feito, p.total));
          barra('Pronto.', 1, 1);
          corpo.insertAdjacentHTML('beforeend', '<p class="ok">Catálogo: +' + r.catalogo.tiposBaixados + ' baixados, ' + r.catalogo.tiposEnviados + ' enviados · Coleção: ' + r.colecao.baixados + '↓ ' + r.colecao.enviados + '↑ · Fotos: ' + r.fotos.baixadas + '↓ ' + r.fotos.enviadas + '↑' + (r.fotos.falhas ? ' · ' + r.fotos.falhas + ' falha(s)' : '') + '</p>');
        } catch (e) { $('#c-erro').textContent = e.message; } finally { $('#c-cancel').hidden = true; }
      };
      $('#c-amb').onclick = () => sync('ambos'); $('#c-bx').onclick = () => sync('baixar'); $('#c-up').onclick = () => sync('enviar');
      $('#c-cancel').onclick = () => C.cancelar();
      const enviar = async (arqs) => {
        for (const f of arqs) { try { await C.enviarArquivo(f, (a, t) => barra('Enviando ' + f.name + ' (' + tam(a) + ' de ' + tam(t) + ')', a, t)); toast('Enviado: ' + f.name); } catch (e) { $('#c-erro').textContent = e.message; } }
        barra('Envio concluído.', 1, 1);
      };
      $('#c-env').onclick = () => $('#c-arq').click(); $('#c-arq').onchange = (e) => enviar(Array.from(e.target.files));
      $('#c-cam').onclick = () => $('#c-foto').click(); $('#c-foto').onchange = (e) => enviar(Array.from(e.target.files));
      $('#c-lst').onclick = async () => {
        try {
          const arr = await C.listarDoPC();
          $('#c-lista').innerHTML = arr.length ? arr.map((a, i) => '<li><span>' + esc(a.nome) + ' <span class="nota">' + tam(a.tamanho) + '</span></span><button data-i="' + i + '" class="primario">Baixar</button></li>').join('') : '<li class="nota">O computador ainda não colocou arquivos para o celular.</li>';
          corpo.querySelectorAll('#c-lista button[data-i]').forEach((b) => b.onclick = async () => {
            const a = arr[+b.dataset.i];
            try { const blob = await C.baixarArquivo(a.nome); if (Ponte.salvarBlob) { toast('Salvo em ' + await Ponte.salvarBlob(blob, a.nome)); return; } const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = a.nome; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
            catch (e) { $('#c-erro').textContent = e.message; }
          });
        } catch (e) { $('#c-erro').textContent = e.message; }
      };
      $('#c-desc').onclick = () => { C.desconectar(); desenhar(); };
    }
    await desenhar();
  }

  function abrir() { return window.ponteNativa ? abrirServidor() : abrirCliente(); }

  function iniciar() {
    const adotou = Ponte.cliente.adotarLinkDaURL();
    if (Ponte.servidor.ativo()) Ponte.servidor.ligar((ev) => { if (ev && ev.tipo === 'arquivo-recebido') toast('📥 Recebido do celular: ' + (ev.nome || 'arquivo')); else if (ev && ev.tipo === 'dispositivo-conectado') toast('📱 Celular conectado'); else if (ev && (ev.tipo === 'dados-recebidos' || ev.tipo === 'foto-recebida') && window.App) App.recarregar(); });
    const b = $('#btn-celular'); if (b) b.addEventListener('click', abrir);
    if (adotou) setTimeout(abrir, 400);
  }
  window.PonteUI = { abrir, iniciar };
  document.addEventListener('DOMContentLoaded', iniciar);
})();
