# APK Android

O APK é o mesmo app web dentro do Capacitor, com leitor de QR nativo (ML Kit) e gravação de arquivos em Documentos/Catálogo Numismático.

## Compilar no GitHub
1. Suba esta pasta para um repositório no GitHub.
2. Aba **Actions → Compilar APK e EXE → Run workflow** (ou crie uma tag `v2.0.0`).
3. Ao terminar, baixe o artefato **apk-android** (arquivo `CatalogoNumismatico-<versão>.apk`).
4. No celular, permita instalar apps de fontes desconhecidas e abra o arquivo.

O APK sai assinado com a chave de depuração (serve para uso pessoal). Para publicar na Play Store seria preciso uma chave própria e o comando `assembleRelease`.

## Usar
No computador: **📱 Celular** mostra o QR Code. No celular: **📱 Celular → Ler QR Code**, depois Sincronizar ou enviar/baixar arquivos. Computador e celular na mesma rede Wi-Fi.

## Local (opcional)
`npm install && npm run www && npx cap add android && node apk/ajustar-android.js && npx cap sync android`, depois abra a pasta `android/` no Android Studio.
