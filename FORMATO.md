# Formato Aberto das Fichas (`fichas-rpg-open-backup`)

Este documento descreve o formato aberto usado pelo **Fichas RPG** quando você usa **"Guardar na gaveta"** (`.json` ou `.html` autocontido).

O objetivo é simples: **você deve conseguir abrir, ler e recuperar suas fichas em qualquer editor de texto daqui a 20 anos**, sem depender deste aplicativo ou de nenhum servidor.

---

## 1. Backup Completo (`.json`)

```json
{
  "format": "fichas-rpg-open-backup",
  "version": 2,
  "type": "full-backup",
  "exportedAt": "2026-12-09T14:30:00.000Z",
  "templates": [
    {
      "id": "tpl_abc123",
      "name": "Ficha Fantasia D20",
      "system": "Fantasia D20",
      "pageCount": 1,
      "pageAspects": [0.7066],
      "pdfBase64": "JVBERi0xLjcK...",
      "fields": [
        {
          "id": "forca",
          "name": "FOR",
          "page": 1,
          "type": "text",
          "x": 5,
          "y": 16.5,
          "width": 13,
          "height": 3.4,
          "fontSize": 15,
          "align": "center",
          "bold": true,
          "color": "#111827",
          "opaque": false,
          "formula": "+mod(@forca)",
          "rollable": true,
          "rollFormula": "1d20+@self"
        }
      ]
    }
  ],
  "characters": [
    {
      "id": "char_xyz789",
      "templateId": "tpl_abc123",
      "name": "Kaelen, o Ladino",
      "campaign": "Curse of Strahd",
      "tags": ["Ladino", "Nv 3"],
      "values": {
        "forca": "14",
        "mod_forca": "+2"
      },
      "session": {
        "hp": { "current": 24, "max": 24 },
        "mp": { "current": 6, "max": 6 },
        "san": { "current": 100, "max": 100 },
        "conditions": ["Concentrando"],
        "counters": [{ "id": "cnt_1", "name": "Adagas", "current": 3, "max": 3 }],
        "notes": "Chave de prata encontrada na taverna."
      },
      "macros": [
        { "id": "mac_1", "name": "Ataque Furtivo", "expr": "1d20+6" }
      ],
      "snapshots": [
        {
          "id": "snap_1",
          "name": "Nível 2",
          "createdAt": 1765290000000,
          "values": {},
          "session": {}
        }
      ]
    }
  ]
}
```

### Convenções dos campos
- **Coordenadas (`x`, `y`, `width`, `height`):** em **porcentagem (`0` a `100`)** da página, com origem no canto superior esquerdo. Isso garante que os campos funcionam em qualquer resolução ou zoom.
- **Tipos de campo (`type`):** `text`, `textarea`, `checkbox`, `select`, `image`.
- **Imagens (`image`):** salvas como `data:image/jpeg;base64,...` dentro de `character.values[fieldId]`.
- **PDF original (`pdfBase64`):** o arquivo `.pdf` original codificado em Base64 padrão.

---

## 2. Fotocópia HTML Autocontida (`.html`)

Quando você escolhe **Baixar Fotocópia (.html)** em **"Guardar na gaveta"**:
1. O arquivo abre diretamente em qualquer navegador (no celular ou PC, sem internet) mostrando todas as suas fichas formatadas e prontas para imprimir.
2. No final do arquivo existe uma tag `<script type="application/json" id="fichas-rpg-backup-data">...</script>` contendo exatamente o mesmo JSON aberto acima.
3. Você pode selecionar esse arquivo `.html` em **Mais → Restaurar da gaveta** para importar tudo de volta no app.
