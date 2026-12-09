# Fichas RPG — Grimório Local

Web App estático (PWA offline) para importar fichas de RPG em PDF editável ou estático, criar múltiplos personagens de sistemas diferentes e jogar direto no navegador — **100% gratuito no GitHub Pages, sem backend e sem build**.

## Funcionalidades
- **Importa PDFs editáveis (AcroForms) ou estáticos:** lê páginas, caixas de texto, áreas multilinha, checkboxes e listas automaticamente.
- **Galeria de Modelos Prontos:** importe fichas originais (Fantasia D20, Investigação/Terror e Sci-Fi/Cyberpunk) em 1 clique, já com fórmulas e campos roláveis.
- **Rolador de Dados & Painel de Mesa:**
  - Suporta notação completa (`1d20+5`, `4d6kh3`, `2d20kl1`, vantagem/desvantagem, críticos/falhas).
  - Macros por personagem e **campos roláveis** clicáveis direto na ficha.
  - Rastreador de sessão: PV, PM/PE, Sanidade, condições ativas, contadores de recursos/slots e anotações.
  - **Versões (Snapshots):** salve e restaure pontos de restauração do personagem (ex.: *"Nível 3"*).
- **Campos Calculados (Fórmulas):** calcule modificadores e totais automaticamente (ex.: `+mod(@forca)`, `floor(@nivel/2)`).
- **Editor de Modelo Avançado:** arraste, redimensione, grade com alinhamento (snap), seleção múltipla (`Shift+Clique`), ajuste fino com setas do teclado, `Ctrl+Z` / `Ctrl+Y`, cor do texto, negrito e fundo branco opaco.
- **Exportar PDF Preenchido de Verdade:** gera e baixa um `.pdf` real preenchido no navegador com `pdf-lib` (além de impressão limpa e JSON).
- **Campanhas, Tags, Retratos e Temas:** organize por campanha/tags, veja o retrato do personagem no card e escolha entre 5 temas visuais (Escuro, Claro, Medieval, Terror, Cyberpunk).
- **PWA Instalável e Offline:** funciona sem internet após o primeiro acesso.
- **Compartilhamento e Backup sem Servidor:**
  - Link compartilhável comprimido na URL + **QR Code**.
  - Backup em arquivo `.json`, pasta sincronizada local (File System Access API) ou **GitHub Gist privado**.
  - **Mesa ao Vivo P2P (WebRTC):** Modo Mestre e Jogadores com PV, condições e rolagens de dados em tempo real.

## Como testar localmente
Como o app usa ES Modules (`<script type="module">`), abra-o através de um servidor local simples:

```powershell
python -m http.server 8000
```

Depois acesse: `http://localhost:8000`

## Como publicar no GitHub Pages (sem build!)
1. Envie todos os arquivos do projeto para a branch `main` do seu repositório no GitHub.
2. Vá em **Settings → Pages**.
3. Em **Source**, escolha **Deploy from a branch**, selecione `main` e `/ (root)`, e clique em **Save**.
4. Em ~1 minuto seu app estará no ar em `https://SEU-USUARIO.github.io/fichas-rpg/`.
