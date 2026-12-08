# Fotos automáticas com IA

Três ferramentas, rodadas pelo Prompt de Comando do Windows, que colocam fotos no catálogo:

| Ferramenta | O que faz |
|---|---|
| `buscar-referencias.mjs` | Procura fotos de catálogo de cada Tipo no **Wikimedia Commons** (gratuito, sem chave) e no **Numista** (opcional, com chave gratuita). A IA confere se a foto é mesmo daquele Tipo (legenda, data, efígie, família) e recorta quando a imagem traz os dois lados juntos. Essas fotos entram como **Fotos do Tipo**. |
| `classificar-minhas-fotos.mjs` | Lê uma pasta com as fotos das **suas** moedas, sem nome nem ordem. A IA identifica o Tipo, o **ano** e, se estiver visível, a **variante/erro**. A moeda é recortada, ligada à data certa e marcada como **possuo**. |
| `montar-saida.mjs` | Junta as fotos aprovadas e gera os arquivos para o app nos dois formatos: **(a)** backup e **(b)** pacotes de período. Também gera um **relatório** com miniaturas para você conferir. |

A IA só **identifica e confere** fotos reais. Ela não desenha moedas.

---

## Passo 1: instalar (uma vez)

1. Instale o **Node.js LTS** pelo site <https://nodejs.org>, se ainda não tiver.
2. Abra o Prompt de Comando na pasta do catálogo e instale as dependências:
   ```bash
   cd C:\Users\doniz\Desktop\catalogo-numismatico
   ```
   ```bash
   npm install
   ```

## Passo 2: acesso à IA (Claude)

A IA usada é o Claude, pela API da Anthropic. A API é cobrada à parte da assinatura do claude.ai e o pagamento é por uso. Os valores estão no fim deste guia.

Escolha **um** destes caminhos:

- **Login pelo navegador** (sem precisar copiar chave): instale a ferramenta `ant` da Anthropic e rode
  ```bash
  ant auth login
  ```
- **Chave de API**: crie uma chave em <https://console.anthropic.com> → *API Keys* e, no Prompt de Comando, rode
  ```bash
  setx ANTHROPIC_API_KEY "sua-chave-aqui"
  ```
  Feche e abra o Prompt de Comando de novo. Nunca mande essa chave para ninguém.

> Se você também usa o Claude Code e ele avisar que o `/login` dele está expirando, rode `/login` nele antes de continuar. Assim ele não passa a usar este login da API sem perguntar.

**Numista (opcional, melhora muito as fotos do Real e das estrangeiras):** crie uma conta grátis em numista.com, peça uma chave de API em *Minha conta → API* e rode
```bash
setx NUMISTA_API_KEY "sua-chave-numista"
```

## Passo 3: exportar o catálogo do app

No app, use **Mais → Backup completo (com fotos)** e salve o arquivo na pasta do catálogo, por exemplo `backup-catalogo.json`.
O backup é necessário porque a maior parte dos seus períodos (Império, República, Cruzeiro, Cruzado, Real) está **só dentro do app**, e não na pasta `dados/`.

## Passo 4: rodar

**Comece pequeno** para ver o resultado e o custo: o `--limite 5` processa só 5 itens.

Fotos de referência:
```bash
npm run fotos:referencias -- --backup backup-catalogo.json --periodo real --limite 5
```

Suas fotos (troque pelo caminho da pasta das suas fotos):
```bash
npm run fotos:minhas -- --backup backup-catalogo.json --pasta "C:\Users\doniz\Pictures\moedas" --limite 5
```

Montar os arquivos para o app:
```bash
npm run fotos:montar -- --backup backup-catalogo.json
```

Tudo vai para a pasta `fotos-ia\`:
```
fotos-ia\referencias\     fotos de catálogo aprovadas
fotos-ia\minhas\          suas fotos identificadas
fotos-ia\revisar\         confiança baixa ou não identificadas: confira antes
fotos-ia\relatorio.html   abra no navegador para conferir tudo com miniaturas
fotos-ia\manifesto.json   registro de tudo (permite parar e continuar)
fotos-ia\saida\           arquivos para o app
```

Pode interromper a qualquer momento (Ctrl+C). Ao rodar de novo, o trabalho já feito é pulado. Depois que estiver satisfeito, rode sem `--limite`.

## Passo 5: conferir

Abra `fotos-ia\relatorio.html`. Cada linha mostra a foto, onde ela vai entrar e **por que a IA decidiu**.
- **Descartar** uma foto: apague o `.jpg` dela.
- **Aprovar** uma que está em `revisar\`: mova o arquivo para `minhas\` (sua peça) ou `referencias\` (catálogo).

Depois rode `npm run fotos:montar -- --backup backup-catalogo.json` de novo.

## Passo 6: colocar no app (escolha um)

**(a) Restaurar o backup com fotos**, que funciona em qualquer versão do app:
**Mais → Restaurar backup…** → `fotos-ia\saida\backup-com-fotos-AAAA-MM-DD.json`.
O catálogo é trocado por esse backup, que é o seu backup do Passo 3 mais as fotos. Por isso, **não mexa no app entre o Passo 3 e este passo**. Se mexer, faça um backup novo e rode só o `fotos:montar` de novo. A IA não é chamada nessa hora.

**(b) Importar os pacotes de período**, que precisa do app atualizado (versão 1.1):
**Importar pacote** → selecione os arquivos de `fotos-ia\saida\pacotes\` → modo **Mesclar** → Importar.
Esse caminho não apaga nada, só acrescenta as fotos e os créditos. **Não use o modo "Substituir"** com esses arquivos: eles só trazem os Tipos que ganharam foto.

Nos dois caminhos:
- uma foto que **você colocou à mão** no app **nunca** é substituída;
- a foto da **sua peça** nunca é trocada por foto de referência;
- a foto da sua peça vai para a **data** (ou variante) identificada e marca **possuo**. Se o Tipo ainda não tem foto, ela vira também a foto do Tipo;
- o crédito (autor, licença, fonte e a frase da IA) aparece ao ampliar a foto.

---

## Opções úteis

| Opção | Para quê |
|---|---|
| `--periodo real` | só um período (id ou parte do nome) |
| `--tipo real-1c` | só um Tipo |
| `--limite 5` | processa só N itens (para testar) |
| `--refazer` | refaz itens já processados |
| `--so-licenca-livre` | (referências) só fotos com licença livre (CC / domínio público) |
| `--aceitar-baixa` | aceita confiança baixa sem mandar para `revisar\` |
| `--sem-possuo` | (suas fotos) não marca "possuo" |
| `--modelo claude-sonnet-5-5` | modelo mais barato (o padrão é `claude-opus-5-5`, mais preciso) |
| `--esforco high` | a IA pensa mais em cada foto (mais lento e mais caro) |
| `--formato a` ou `--formato b` | (montar) gera só um dos formatos |
| `--incluir-revisar` | (montar) inclui também as fotos da pasta `revisar\` |

## Custos (estimativa com o modelo padrão)

- Referências: cerca de **US$ 0,03 a 0,06 por Tipo**. O catálogo inteiro (≈170 Tipos) sai por volta de US$ 5 a 10.
- Suas fotos: cerca de **US$ 0,02 a 0,04 por foto**.

Cada execução mostra no final o total de tokens e o custo aproximado.

## Dicas para fotografar suas moedas

- Uma moeda por foto, ou o anverso e o reverso **lado a lado** na mesma foto: a IA separa os dois.
- Fundo liso e escuro ou cinza, luz lateral suave e sem flash. A legenda e a data precisam estar legíveis.
- Para variantes e erros, tire também um close do detalhe (carimbo, data emendada, cunho quebrado).
- Prefira JPG. Fotos HEIC do iPhone: ajuste a câmera para "Mais compatível" ou converta antes.

## Direitos das fotos de referência

Cada foto guarda autor, licença e endereço de origem.
- As do **Wikimedia Commons** têm licença livre (em geral CC BY-SA): basta manter o crédito.
- As do **Numista** pertencem a quem fotografou. Muitas permitem só uso **não comercial**. Para um catálogo pessoal isso costuma servir. Se for publicar ou vender o catálogo, use `--so-licenca-livre`.
