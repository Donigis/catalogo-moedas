#!/usr/bin/env node
/* Ajusta o projeto Android gerado por `npx cap add android`: tráfego HTTP na rede local e permissões. */
const fs = require('fs'), path = require('path');
const p = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
let x = fs.readFileSync(p, 'utf8');
if (!/usesCleartextTraffic/.test(x)) x = x.replace('<application', '<application android:usesCleartextTraffic="true"');
['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.ACCESS_WIFI_STATE', 'android.permission.CAMERA'].forEach((perm) => {
  if (!x.includes(perm)) x = x.replace('</manifest>', '    <uses-permission android:name="' + perm + '" />\n</manifest>');
});
fs.writeFileSync(p, x);
console.log('AndroidManifest ajustado.');
