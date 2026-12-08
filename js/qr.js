/* qr.js — gerador de QR Code (modo byte, correção L/M/Q, versões 1–10), sem dependências.
 * Uso:  QR.svg('http://192.168.0.10:47831/?ponte=ABC', { escala: 6, margem: 4, nivel: 'M' })  → string SVG
 *       QR.matriz(texto, nivel)                                                              → { n, modulos[][] }
 * Funciona no navegador (window.QR) e no Node (module.exports) — usado nos testes.
 */
(function (raiz) {
  'use strict';

  /* ---------- Galois GF(256) ---------- */
  const EXP = new Array(512), LOG = new Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

  function geradorRS(n) {
    let p = [1];
    for (let i = 0; i < n; i++) {
      const q = new Array(p.length + 1).fill(0);
      for (let j = 0; j < p.length; j++) { q[j] ^= p[j]; q[j + 1] ^= mul(p[j], EXP[i]); }
      p = q;
    }
    return p; // coeficientes do termo de maior grau para o menor (líder = 1)
  }
  function resto(dados, nEc) {
    const g = geradorRS(nEc);
    const r = dados.concat(new Array(nEc).fill(0));
    for (let i = 0; i < dados.length; i++) {
      const c = r[i];
      if (c !== 0) for (let j = 0; j < g.length; j++) r[i + j] ^= mul(g[j], c);
    }
    return r.slice(dados.length);
  }

  /* ---------- tabelas (versão 1–10): [ecPorBloco, [[nBlocos, dadosPorBloco], ...]] ---------- */
  const BLOCOS = {
    L: { 1: [7, [[1, 19]]], 2: [10, [[1, 34]]], 3: [15, [[1, 55]]], 4: [20, [[1, 80]]], 5: [26, [[1, 108]]], 6: [18, [[2, 68]]], 7: [20, [[2, 78]]], 8: [24, [[2, 97]]], 9: [30, [[2, 116]]], 10: [18, [[2, 68], [2, 69]]] },
    M: { 1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]], 6: [16, [[4, 27]]], 7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]] },
    Q: { 1: [13, [[1, 13]]], 2: [22, [[1, 22]]], 3: [18, [[2, 17]]], 4: [26, [[2, 24]]], 5: [18, [[2, 15], [2, 16]]], 6: [24, [[4, 19]]], 7: [18, [[2, 14], [4, 15]]], 8: [22, [[4, 18], [2, 19]]], 9: [20, [[4, 16], [4, 17]]], 10: [24, [[6, 19], [2, 20]]] }
  };
  const ALINHAMENTO = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
  const BITS_NIVEL = { L: 1, M: 0, Q: 3, H: 2 };

  function capacidade(v, nivel) {
    const [, grupos] = BLOCOS[nivel][v];
    return grupos.reduce((a, [n, d]) => a + n * d, 0);
  }

  function utf8(texto) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(texto));
    return Array.from(Buffer.from(texto, 'utf8'));
  }

  /* ---------- fluxo de dados ---------- */
  function montarCodewords(bytes, v, nivel) {
    const bits = [];
    const poe = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
    poe(4, 4);                              // modo byte
    poe(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach((b) => poe(b, 8));
    const total = capacidade(v, nivel) * 8;
    for (let i = 0; i < 4 && bits.length < total; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const cw = [];
    for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; cw.push(b); }
    for (let pad = 0; cw.length < capacidade(v, nivel); pad ^= 1) cw.push(pad ? 0x11 : 0xec);

    const [nEc, grupos] = BLOCOS[nivel][v];
    const blocos = [];
    let pos = 0;
    grupos.forEach(([n, d]) => { for (let i = 0; i < n; i++) { const dados = cw.slice(pos, pos + d); pos += d; blocos.push({ dados, ec: resto(dados, nEc) }); } });
    const out = [];
    const maxD = Math.max(...blocos.map((b) => b.dados.length));
    for (let i = 0; i < maxD; i++) blocos.forEach((b) => { if (i < b.dados.length) out.push(b.dados[i]); });
    for (let i = 0; i < nEc; i++) blocos.forEach((b) => out.push(b.ec[i]));
    return out;
  }

  /* ---------- matriz ---------- */
  function bch(valor, poli) {
    const comp = (x) => { let n = 0; while (x) { n++; x >>>= 1; } return n; };
    const lp = comp(poli);
    let d = valor << (lp - 1);
    while (comp(d) >= lp) d ^= poli << (comp(d) - lp);
    return (valor << (lp - 1)) | d;
  }

  function criarMatriz(v) {
    const n = 17 + 4 * v;
    const m = Array.from({ length: n }, () => new Array(n).fill(null));
    const reservado = Array.from({ length: n }, () => new Array(n).fill(false));
    const poe = (r, c, val, res) => { if (r >= 0 && r < n && c >= 0 && c < n) { m[r][c] = val; if (res !== false) reservado[r][c] = true; } };

    const localizador = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const dentro = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const val = dentro && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        poe(r0 + r, c0 + c, !!val);
      }
    };
    localizador(0, 0); localizador(0, n - 7); localizador(n - 7, 0);

    const pos = ALINHAMENTO[v];
    pos.forEach((r) => pos.forEach((c) => {
      if (reservado[r][c]) return;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) poe(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }));

    for (let i = 8; i < n - 8; i++) {
      if (m[6][i] === null) poe(6, i, i % 2 === 0);
      if (m[i][6] === null) poe(i, 6, i % 2 === 0);
    }

    poe(n - 8, 8, true); // módulo escuro fixo
    for (let i = 0; i < 9; i++) { if (!reservado[8][i]) poe(8, i, false); if (!reservado[i][8]) poe(i, 8, false); }
    for (let i = 0; i < 8; i++) { poe(8, n - 1 - i, false); poe(n - 1 - i, 8, false); }
    poe(n - 8, 8, true);

    if (v >= 7) {
      const info = bch(v, 0x1f25);
      for (let i = 0; i < 18; i++) {
        const bit = ((info >> i) & 1) === 1;
        poe(Math.floor(i / 3), n - 11 + (i % 3), bit);
        poe(n - 11 + (i % 3), Math.floor(i / 3), bit);
      }
    }
    return { n, m, reservado };
  }

  const MASCARAS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ];

  function colocarDados(base, codewords) {
    const { n, m, reservado } = base;
    const bits = [];
    codewords.forEach((b) => { for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1); });
    let k = 0, sobe = true;
    for (let c = n - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (let i = 0; i < n; i++) {
        const r = sobe ? n - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const cc = c - dc;
          if (!reservado[r][cc]) { m[r][cc] = k < bits.length ? bits[k] === 1 : false; k++; }
        }
      }
      sobe = !sobe;
    }
  }

  function aplicarMascara(base, idx, nivel) {
    const { n, m, reservado } = base;
    const out = m.map((l) => l.slice());
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!reservado[r][c] && MASCARAS[idx](r, c)) out[r][c] = !out[r][c];
    // informação de formato
    const fmt = (bch((BITS_NIVEL[nivel] << 3) | idx, 0x537) ^ 0x5412);
    const bit = (i) => ((fmt >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) out[i][8] = bit(i);
    out[7][8] = bit(6); out[8][8] = bit(7); out[8][7] = bit(8);
    for (let i = 9; i < 15; i++) out[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) out[8][n - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) out[n - 15 + i][8] = bit(i);
    out[n - 8][8] = true;
    return out;
  }

  function penalidade(mat) {
    const n = mat.length;
    let p = 0;
    for (let r = 0; r < n; r++) {
      for (const linha of [mat[r], mat.map((l) => l[r])]) {
        let corrida = 1;
        for (let i = 1; i < n; i++) {
          if (linha[i] === linha[i - 1]) { corrida++; if (i === n - 1 && corrida >= 5) p += 3 + (corrida - 5); }
          else { if (corrida >= 5) p += 3 + (corrida - 5); corrida = 1; }
        }
      }
    }
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) p += 3;
    }
    const padrao = [true, false, true, true, true, false, true, false, false, false, false];
    const inverso = padrao.slice().reverse();
    const bate = (get, i, pt) => pt.every((x, k) => get(i + k) === x);
    for (let r = 0; r < n; r++) for (let c = 0; c <= n - 11; c++) {
      if (bate((k) => mat[r][k], c, padrao) || bate((k) => mat[r][k], c, inverso)) p += 40;
      if (bate((k) => mat[k][r], c, padrao) || bate((k) => mat[k][r], c, inverso)) p += 40;
    }
    let escuros = 0;
    mat.forEach((l) => l.forEach((x) => { if (x) escuros++; }));
    p += Math.floor(Math.abs((escuros * 100) / (n * n) - 50) / 5) * 10;
    return p;
  }

  function matriz(texto, nivel) {
    nivel = nivel || 'M';
    const bytes = utf8(String(texto));
    let v = 1;
    const cab = (ver) => 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;
    while (v <= 10 && cab(v) > capacidade(v, nivel) * 8) v++;
    if (v > 10) throw new Error('Texto longo demais para o QR (máx. ~210 caracteres no nível M).');
    const cw = montarCodewords(bytes, v, nivel);
    const base = criarMatriz(v);
    colocarDados(base, cw);
    let melhor = null, melhorP = Infinity;
    for (let i = 0; i < 8; i++) {
      const mat = aplicarMascara(base, i, nivel);
      const p = penalidade(mat);
      if (p < melhorP) { melhorP = p; melhor = mat; }
    }
    return { n: melhor.length, versao: v, modulos: melhor };
  }

  function svg(texto, op) {
    op = op || {};
    const { n, modulos } = matriz(texto, op.nivel || 'M');
    const margem = op.margem === undefined ? 4 : op.margem;
    const esc = op.escala || 6;
    const tam = (n + margem * 2);
    let d = '';
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (modulos[r][c]) { let f = c; while (f < n && modulos[r][f]) f++; d += 'M' + (c + margem) + ' ' + (r + margem) + 'h' + (f - c) + 'v1h-' + (f - c) + 'z'; c = f; } else c++;
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + tam + ' ' + tam + '" width="' + tam * esc + '" height="' + tam * esc + '" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }

  const API = { matriz, svg };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else raiz.QR = API;
})(typeof window !== 'undefined' ? window : globalThis);
