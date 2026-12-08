# Catálogo Numismático Brasileiro

Catálogo offline de moedas que circularam no Brasil, organizado por **período → Tipo → datas → variantes/erros**, com suas fotos.
Os dados entram por **pacotes de período** em JSON (um período por arquivo) e podem ser mesclados sem perder fotos nem anotações.

## Estrutura

```
index.html                 interface
css/estilo.css
js/schema.js               validação do pacote (mesmas regras do JSON Schema)
js/seed.js                 pacotes de fábrica embutidos (GERADO — ver abaixo)
js/db.js                   banco local (IndexedDB)
js/imagens.js              fotos (anverso, reverso, detalhe/macro, borda)
js/dados.js                importar / mesclar / exportar / backup
js/app.js                  telas
schema/pacote-periodo.schema.json   contrato formal do pacote (JSON Schema 2020-12)
dados/colonia-1500-1815.json        pacote do período Colônia (1500–1815)
exemplos/modelo-pacote-periodo.json        modelo comentado para novos períodos
exemplos/pacote-exemplos-de-fabrica.json   cópia do pacote de fábrica
exemplos/pacote-teste-mesclagem.json       pacote [TESTE] para conferir a mesclagem
ferramentas/gerar-seed.js           regenera js/seed.js a partir de dados/*.json
ferramentas/validar-pacotes.js      valida pacotes pela linha de comando
ferramentas/fotos/                  fotos automáticas com IA (ver ferramentas/fotos/LEIA-ME.md)
electron/main.js · package.json     aplicativo de desktop (.exe)
```

## Usar sem instalar nada

Dê dois cliques em `index.html` (Chrome, Edge ou Firefox). Na primeira abertura o pacote Colônia é instalado.
Os dados ficam no navegador daquele computador. Para levar para outro lugar, use **Mais → Backup completo (com fotos)**.

## Como funciona

- **Tipo** = mesmo desenho + mesma liga + mesmo módulo. Os anos ficam na tabela de **datas**, cada um com letra monetária, tiragem e nota histórica.
- **Tiragem** é um número inteiro **ou** exatamente `"Desconhecida / Não documentada"`. Nada de estimativas.
- **Variantes/erros** têm tipo de anomalia (recunho, carimbo duplo, data emendada, mula, eixo girado…), explicação técnica e "dica de foto". Cada uma tem lugar próprio para fotos.
- **Fotos** podem ir em Tipos, em datas e em variantes (clique no "+" ou arraste o arquivo). Fotos grandes são reduzidas para 1800 px.
- **Minha coleção**: marque "possuo", o estado e notas por Tipo, data ou variante.
- **Confiança** (alta/média/baixa) mostra o grau de segurança de cada registro. A cor da borda do cartão indica isso. Os campos "Notas de pesquisa" dizem o que conferir.

### Importar e mesclar

**Importar pacote** valida o arquivo e mostra os erros antes de gravar qualquer coisa.

| Modo | O que faz |
|---|---|
| **Mesclar** (padrão) | Casa Tipos por `id`, datas por `ano_texto` + `letra_monetaria` e variantes por `id`. Acrescenta o que é novo, atualiza só os campos preenchidos e nunca apaga nada. Listas como casas da moeda e referências são unidas. |
| **Substituir** | Os Tipos do período passam a ser exatamente os do pacote. |

Nos dois modos, fotos e dados de coleção são preservados.

Para testar a mesclagem, importe `exemplos/pacote-teste-mesclagem.json`: aparecem 1 Tipo novo, 1 data nova e 1 variante nova, todos marcados `[TESTE]`. Para tirar o conteúdo de teste, importe de novo `dados/colonia-1500-1815.json` no modo **Substituir**. A opção **Mais → Reinstalar exemplos de fábrica** só mescla, então não remove esse conteúdo.

### Fotos automáticas com IA

**Pelo app (recomendado):** clique em **📷 Fotos com IA**. Na aba *Configuração*, escolha Gemini ou Claude e cole a chave. Depois:
- *Fotos de catálogo* busca e confere fotos de referência para os Tipos sem foto;
- *Minhas moedas* recebe as fotos das suas moedas arrastadas para a janela.

Vários itens são processados ao mesmo tempo e as fotos são gravadas direto no catálogo. As chaves ficam só neste navegador.

**Pela linha de comando (alternativa):**

Em `ferramentas/fotos/` há três ferramentas:
- uma busca fotos de referência (Wikimedia Commons e Numista) e deixa a IA conferir se cada foto é mesmo daquele Tipo;
- uma identifica as fotos das **suas** moedas (Tipo, ano e variante), recorta a moeda e a liga à data certa;
- uma gera os arquivos para o app, como **backup com fotos** ou como **pacotes de período 1.1**.

O passo a passo está em `ferramentas/fotos/LEIA-ME.md`.

**Schema 1.1**: Tipos, datas e variantes aceitam o campo opcional `imagens`, com lado, origem, `dataUrl`, fonte, autor, licença e verificação. Ao importar, o app copia as fotos para o banco de fotos e guarda o crédito. Uma foto que você colocou à mão nunca é substituída. Pacotes 1.0 continuam valendo.

### Criar o pacote de um novo período

1. Copie `exemplos/modelo-pacote-periodo.json`, troque `periodo.id` (ex.: `imperio-1822-1889`) e preencha os Tipos.
2. Valide com **Mais → Validar arquivo JSON…**, ou rode `node ferramentas/validar-pacotes.js arquivo.json`.
3. Importe. Se quiser que ele venha "de fábrica", coloque-o em `dados/` e rode `npm run seed`.

---

## Gerar o executável do Windows (.exe), passo a passo

> Faça isto **num computador Windows**. Também dá para gerar a partir de Linux/macOS com Wine, mas é mais trabalhoso.

1. **Instale o Node.js LTS**: baixe em <https://nodejs.org> (versão LTS, instalador `.msi`) e avance com as opções padrão.
2. **Copie a pasta** `catalogo-numismatico` para, por exemplo, `C:\catalogo-numismatico`.
3. **Abra o Prompt de Comando** (tecla Windows → digite `cmd` → Enter) e entre na pasta:
   ```bash
   cd C:\catalogo-numismatico
   ```
4. **Instale as dependências**, que são o Electron e o electron-builder. A primeira vez demora alguns minutos:
   ```bash
   npm install
   ```
5. **Teste o aplicativo** antes de empacotar:
   ```bash
   npm start
   ```
   A janela do catálogo deve abrir. Feche-a para continuar.
6. **Gere o instalador e a versão portátil:**
   ```bash
   npm run dist
   ```
7. Os arquivos ficam em `dist\`:
   - `Catalogo Numismatico BR Setup 1.1.0.exe`: instalador com atalho na área de trabalho.
   - `CatalogoNumismatico-Portatil-1.1.0.exe`: roda direto, sem instalar (bom para pendrive).

   Só a versão portátil: `npm run dist:portable`.

**Notas**
- O Windows SmartScreen pode avisar "Editor desconhecido" porque o .exe não é assinado digitalmente. Clique em *Mais informações → Executar assim mesmo*.
- No aplicativo, os dados e as fotos ficam em `%APPDATA%\Catalogo Numismatico BR`. **Menu Ajuda → Pasta de dados do aplicativo** abre essa pasta. Faça backups pelo menu **Mais → Backup completo**.
- O banco do aplicativo .exe é **separado** do banco do navegador. Para levar dados de um para o outro, use Backup e depois Restaurar.
- Ícone próprio: coloque um `build/icon.ico` (256×256) na pasta. O electron-builder usa esse arquivo automaticamente.

---

## Sobre os dados do período Colônia (1500–1815)

30 Tipos, 75 linhas de datas e 38 variantes/anomalias. Cobrem a prata portuguesa circulante, os reales macuquinos, os colunários e os de busto, os carimbos de 1643 e 1663 e o escudete, as obsidionais da WIC (1645/46 e 1654) e as moedas provinciais de 1695. Também estão os dobrões de Vila Rica, o sistema de escudos de D. João V ao Príncipe Regente, a prata e o cobre coloniais, o carimbo de Minas (1808), o 960 réis e o escudete sobre cobre (1809).

**Critérios de rigor adotados**
- As tiragens anuais coloniais não estão publicadas por casa, ano e valor, por isso aparecem como `"Desconhecida / Não documentada"`. A única quantidade citada (≈ 82 kg e ≈ 81 kg de ouro amoedados pela WIC) está na nota histórica, e não como tiragem.
- Peso só foi informado quando deriva do padrão legal (oitava = 3,586 g; peça de 6.400 réis = 4 oitavas ≈ 14,34 g; dobrão ≈ 53,78 g). Os demais ficaram `null`.
- Faixas de anos (ex.: "1728–1734") aparecem onde a lista exata de combinações ano × casa × valor não pôde ser confirmada. Desmembre-as com o catálogo Bentes ou o Livro das Moedas do Brasil.
- Três Tipos são **agrupadores provisórios** de confiança baixa e precisam ser desmembrados por desenho: prata colonial 640–20 réis, cobre de D. José/D. Maria e ouro de 1703–1726.
- Números de catálogo (Bentes/LMB/KM) **não** foram preenchidos, para não introduzir números errados.

## Novidades da versão 2.0

- **Mais períodos:** Império (1822–1889), República em réis, Cruzeiro, Cruzeiro Novo, Cruzado, Cruzeiro (1990) e Real, além de Colônia e Reino Unido. Tipos de baixa confiança são agrupadores provisórios; confira no Bentes ou no LMB antes de usar como referência.
- **Vitrine nova**, tela "Minha coleção", Referência (glossário, conservação, sistemas monetários) e Ferramentas (valor de fusão, réis → cruzeiro).
- **📱 Ponte com o celular:** o computador mostra um QR Code; o celular abre o catálogo, sincroniza catálogo, coleção e fotos, e troca arquivos nos dois sentidos. Detalhes em `docs/PONTE-PROTOCOLO.md`. Teste do servidor: `npm run test:ponte`.
- O APK Android (Capacitor + GitHub Actions) está pronto: veja "Novidades da versão 2.1".

## Novidades da versão 2.1

### Uma ficha por moeda, um lugar de foto por data
- De 1942 até hoje, cada **valor × desenho × liga** tem a sua ficha (ex.: *50 centavos Rio Branco em cuproníquel* e *50 centavos Rio Branco em aço inox* são fichas separadas). São 137 fichas e 465 datas, geradas por `ferramentas/gerar-moderno.js` (`npm run moderno`).
- A ficha abre no **Álbum de datas**: cada ano tem anverso e reverso próprios (arraste a foto para o círculo), "possuo", estado de conservação e tiragem. "mais" abre detalhe e borda.
- A grade agrupa as moedas por **família/série** (1ª família, 2ª família, comemorativas, Rio 2016…), em ordem de valor, com barra de quantas datas você já tem.
- As fichas agrupadoras antigas ("1994–2026 (faixa)") saem sozinhas na atualização. Se tiverem fotos ou dados da sua coleção, ficam marcadas "ficha antiga" para você mover as fotos.

### Provas, ensaios e provas de material
- Categorias novas: **Prova (proof/espécime)**, **Ensaio monetário (pattern)** e **Prova de material/metal**. No filtro "Categoria" use "★ Provas, ensaios e provas de material".
- Cada data tem um **acabamento**: circulação, flor de cunho, prova, prova de material, ensaio ou espécime. Uma prova de 2019 fica separada da moeda comum de 2019, com fotos próprias. O mesmo vale para a marca de casa da moeda (ex.: 50 centavos 2019 "A", cunhados na Holanda).
- **+ Nova moeda** (topo) cadastra qualquer moeda, prova ou ensaio sem mexer em JSON. **+ Adicionar data / prova / ensaio** no álbum acrescenta anos (aceita "1998-2004, 2010").

### Rigor dos dados
- Tiragem só aparece quando a fonte publica (50 centavos e 1 real do Real; comemorativas). As demais ficam "Desconhecida / Não documentada".
- Anos que vêm de uma faixa e ainda não foram confirmados aparecem com borda tracejada e a etiqueta **a confirmar**.
- Metais que a fonte não informou trazem "(a confirmar)".
- **República em réis (1889–1942):** 67 fichas, 286 datas e 17 variantes/erros (RÉIZ, BBASIL, 4.000 réis de 16 e 20 raios, 400 réis 1914 de pescoço alto/baixo, bordas poligonais…). Peso, diâmetro e tiragem por ano vêm do catálogo Moedas do Brasil. Quando a fonte soma dois anos ("inclui as de 1937"), o total vai na nota, não na tiragem. Ainda sem especificações: tipos de 1913 (KM 512–514), série 1924–1934 e 1ª emissão de 1935.

### Compilar no GitHub (APK do celular e EXE do Windows)
O arquivo `.github/workflows/compilar.yml` compila tudo nos servidores do GitHub, sem instalar nada no seu PC:
1. Crie um repositório (pode ser privado) em <https://github.com/new>.
2. Na pasta `catalogo-numismatico`, rode:
   ```bash
   git init
   git add .
   git commit -m "Catálogo 2.1"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
   git push -u origin main
   ```
3. No GitHub, abra a aba **Actions** e espere o "Compilar APK e EXE" ficar verde (≈ 10 min).
4. Clique na execução → **Artifacts** → `apk-android` (o APK) e `exe-windows` (instalador e portátil).
5. Para baixar direto no celular, crie uma versão: `git tag v2.1.0` e `git push --tags`. O APK aparece em **Releases**, que abre bem no navegador do celular.
6. No Android, permita "instalar apps desta fonte" quando ele pedir. O APK é de depuração (não assinado para a Play Store), o que basta para uso próprio.

No celular, o app funciona sozinho (offline). Para trocar dados com o PC: no computador abra **📱 Celular** e, no app do celular, **📱 Celular → Ou digite à mão** com o endereço e o código mostrados no PC (mesmo Wi-Fi).
