#!/usr/bin/env node
/* Copia o app web para www/ (pasta que o Capacitor empacota no APK Android).
 * Uso: node ferramentas/preparar-www.js
 */
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const destino = path.join(raiz, 'www');
const itens = ['index.html', 'manifest.webmanifest', 'css', 'js', 'assets', 'schema'];

fs.rmSync(destino, { recursive: true, force: true });
fs.mkdirSync(destino, { recursive: true });
for (const it of itens) {
  const de = path.join(raiz, it);
  if (fs.existsSync(de)) fs.cpSync(de, path.join(destino, it), { recursive: true });
}
console.log('www/ pronto:', itens.filter((i) => fs.existsSync(path.join(raiz, i))).join(', '));
