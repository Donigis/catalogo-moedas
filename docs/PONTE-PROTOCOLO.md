# Protocolo da Ponte PC ↔ Celular (v1)

O aplicativo de computador (Electron) liga um servidor HTTP na rede local. O celular (navegador pelo QR Code ou o futuro APK) é o cliente.

- **Pareamento:** QR Code com `http://IP:PORTA/?ponte=CODIGO`. O código vai no cabeçalho `X-Ponte-Token` (ou `?t=`).
- **Segurança:** só para Wi-Fi de confiança (HTTP, sem TLS). Código comparado por hash em tempo constante; 10 falhas bloqueiam o IP por 60 s; nomes de arquivo sanitizados; só uma lista fixa de arquivos do app é servida.
- **Dispositivo:** cabeçalhos `X-Dispositivo` (id) e `X-Dispositivo-Nome` (nome codificado).

## Rotas
| Método | Rota | Função |
|---|---|---|
| GET | `/api/info` | identifica o app (sem código) |
| POST | `/api/parear` | confirma o código e registra o aparelho |
| GET | `/api/manifesto` | períodos (com hash), coleção e fotos |
| GET/POST | `/api/periodo/:id`, `/api/periodo` | baixa ou envia pacote de período |
| GET/POST | `/api/colecao` | baixa ou envia registros da coleção |
| GET/PUT | `/api/imagem/:id` | foto; metadados em `X-Imagem-Meta` (JSON em base64) |
| GET | `/api/arquivos/{entrada\|saida}` | lista arquivos |
| GET | `/api/arquivos/saida/:nome` | baixa arquivo do PC |
| POST | `/api/arquivos/entrada` | envia arquivo ao PC (`X-Nome-Arquivo`, corpo bruto, limite 4 GB) |

## Regras de sincronização (nunca apaga)
- Período/Tipo ausente é copiado; Tipo editado à mão (`_local.editado_em`) vence.
- Coleção: vale o `atualizado_em` mais recente.
- Fotos: copia as que faltam; troca só por foto mais nova; foto própria nunca é trocada por foto de referência.

## Para o APK (próxima etapa)
O APK é este mesmo app web dentro do Capacitor. Registrar o leitor de QR nativo com `Ponte.registrarLeitorQR(async () => textoLido)`. Requer tráfego HTTP liberado (cleartext) para a rede local.
