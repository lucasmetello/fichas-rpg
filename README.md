# Fichas RPG

> *"Uma ficha que abre sem internet, guarda o que você escreve e nunca te pede nada em troca."*

Web App estático (PWA 100% offline, **zero CDN e zero servidor**) pensado com a filosofia do **lápis e papel**: abrir, jogar, fechar. Funciona gratuitamente no GitHub Pages.

## Filosofia e Funcionalidades
- **100% Offline de verdade:** todas as bibliotecas (`pdf.js`, `pdf-lib`, `qrcode`) vivem na pasta `vendor/` do próprio repositório e são cacheadas pelo Service Worker. Funciona até no ônibus a caminho da casa do mestre.
- **Armazenamento Persistente:** solicita `navigator.storage.persist()` para que o navegador não apague suas fichas automaticamente.
- **Guardar na gaveta:** baixe um único arquivo com todas as suas fichas para mandar por e-mail, WhatsApp ou pendrive:
  - **Fotocópia autocontida (`.html`):** abre e imprime em qualquer navegador sem precisar do app — e também pode ser reimportada de volta aqui.
  - **Formato aberto e documentado (`.json`):** legível em qualquer editor de texto daqui a 20 anos (veja [FORMATO.md](./FORMATO.md)).
  - **Lembrete gentil:** avisa discretamente quando faz tempo que você não guarda uma cópia.
- **Interface Lápis e Papel:**
  - **Tela inicial:** uma pilha limpa de fichas. Clicou, abriu.
  - **Modo Mesa:** ficha grande, rolador de dados (`1d20+5`, `4d6kh3`, vantagem/desvantagem), campos roláveis, PV/PM/Sanidade, condições, anotações, versões (snapshots) e botão **Imprimir** sempre visível.
  - **Emprestar ficha:** compartilhe uma cópia por **Link ou QR Code** (gerado 100% offline).
  - **Modo Preparação (no menu `⋯ Mais`):** importe fichas em PDF (AcroForms ou estáticas), escolha modelos prontos offline e ajuste campos no Editor de Modelo (grade, seleção múltipla, `Ctrl+Z`, fórmulas automáticas).

## Como testar localmente
```powershell
python -m http.server 8000
```
Acesse `http://localhost:8000`.

## Como publicar no GitHub Pages (sem build!)
1. Envie todos os arquivos do repositório (incluindo `vendor/`) para a branch `main`.
2. Vá em **Settings → Pages** → **Deploy from a branch** → `main` e `/ (root)`.
3. Em ~1 minuto seu app estará no ar e pronto para instalar offline.
