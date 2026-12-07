# Fichas RPG — Grimório Local

Web App estático (visual escuro) para importar fichas de RPG em PDF editável (ou estáticas), criar múltiplos personagens de sistemas diferentes e salvar tudo automaticamente no navegador — sem depender de servidor ou build.

## O que ele faz
- **Importa PDFs editáveis (AcroForms):** lê automaticamente páginas, caixas de texto, áreas multilinha, checkboxes e listas.
- **Múltiplos sistemas e personagens:** importe um modelo (ex.: D&D 5e, Tormenta20, Ordem Paranormal, Call of Cthulhu) e crie quantos personagens quiser a partir dele.
- **Auto-save local (IndexedDB):** tudo é salvo automaticamente no navegador enquanto você digita.
- **Modo Consertar Modelo:** arraste, redimensione, ajuste fonte/alinhamento, apague ou crie novos campos por cima do PDF (funciona até com fichas que não são editáveis).
- **Backup em 1 clique:** exporte/importe um arquivo `.json` completo (modelos + fichas) ou exporte um personagem individual.
- **Impressão limpa:** botão **Imprimir** pronto para gerar PDF preenchido ou imprimir direto.

> **Dica de segurança:** os dados ficam salvos localmente no navegador (IndexedDB). Use o botão **Exportar Backup** periodicamente para guardar uma cópia no seu computador ou na nuvem.
