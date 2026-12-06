# Fichas RPG — Grimório Local

Web App estático (visual escuro) para importar fichas de RPG em PDF editável (ou estáticas), criar múltiplos personagens de sistemas diferentes e salvar tudo automaticamente no navegador — sem depender de servidor ou build.

## O que ele faz
- **Importa PDFs editáveis (AcroForms):** lê automaticamente páginas, caixas de texto, áreas multilinha, checkboxes e listas.
- **Múltiplos sistemas e personagens:** importe um modelo (ex.: D&D 5e, Tormenta20, Ordem Paranormal, Call of Cthulhu) e crie quantos personagens quiser a partir dele.
- **Auto-save local (IndexedDB):** tudo é salvo automaticamente no navegador enquanto você digita.
- **Modo Consertar Modelo:** arraste, redimensione, ajuste fonte/alinhamento, apague ou crie novos campos por cima do PDF (funciona até com fichas que não são editáveis).
- **Backup em 1 clique:** exporte/importe um arquivo `.json` completo (modelos + fichas) ou exporte um personagem individual.
- **Impressão limpa:** botão **Imprimir** pronto para gerar PDF preenchido ou imprimir direto.

## Como testar localmente
Como o app usa ES Modules (`<script type="module">`), abra-o através de um servidor local simples (não clique duas vezes direto no `index.html`):

```powershell
cd C:\Users\lucas\.gemini\antigravity\scratch\fichas-rpg
python -m http.server 8000
```

Depois acesse: `http://localhost:8000`

## Como publicar no GitHub Pages (sem build!)
1. Crie um repositório novo no GitHub (ex.: `fichas-rpg`).
2. Envie todos os arquivos desta pasta (`index.html`, `styles.css`, `js/`, `README.md`) para a branch `main`.
3. No repositório, vá em **Settings → Pages**.
4. Em **Source**, escolha **Deploy from a branch**, selecione `main` e `/ (root)`, e clique em **Save**.
5. Em ~1 minuto seu app estará no ar em `https://SEU-USUARIO.github.io/fichas-rpg/`.

> **Dica de segurança:** os dados ficam salvos localmente no navegador (IndexedDB). Use o botão **Exportar Backup** periodicamente para guardar uma cópia no seu computador ou na nuvem.
