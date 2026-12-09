const DB_NAME = 'fichas-rpg-db';
const DB_VERSION = 1;
const STORE_TEMPLATES = 'templates';
const STORE_CHARACTERS = 'characters';

const LAST_BACKUP_KEY = 'fichas_rpg_last_backup_at';
const LAST_EDIT_KEY = 'fichas_rpg_last_edit_at';
const REMINDER_DISMISSED_KEY = 'fichas_rpg_reminder_dismissed_at';
const REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
        db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CHARACTERS)) {
        const charStore = db.createObjectStore(STORE_CHARACTERS, { keyPath: 'id' });
        charStore.createIndex('templateId', 'templateId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txRequest(storeName, mode, operation) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = operation(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export function generateId(prefix = 'id') {
  if (crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// --- Armazenamento Persistente (navigator.storage.persist) ---

export async function requestPersistentStorage() {
  const result = {
    supported: Boolean(navigator.storage && navigator.storage.persist),
    persisted: false,
    usageMB: null,
    quotaMB: null,
  };
  try {
    if (navigator.storage?.persisted) {
      result.persisted = await navigator.storage.persisted();
    }
    if (!result.persisted && navigator.storage?.persist) {
      result.persisted = await navigator.storage.persist();
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') result.usageMB = (est.usage / 1024 / 1024).toFixed(1);
      if (typeof est.quota === 'number') result.quotaMB = (est.quota / 1024 / 1024).toFixed(0);
    }
  } catch (err) {
    console.warn('Storage persist check failed:', err);
  }
  return result;
}

// --- Lembrete Gentil de Cópia ---

export function recordSheetEdit() {
  localStorage.setItem(LAST_EDIT_KEY, String(Date.now()));
}

export function recordBackupDone() {
  const now = String(Date.now());
  localStorage.setItem(LAST_BACKUP_KEY, now);
  localStorage.removeItem(REMINDER_DISMISSED_KEY);
}

export function dismissBackupReminder() {
  localStorage.setItem(REMINDER_DISMISSED_KEY, String(Date.now()));
}

export function getLastBackupTimestamp() {
  const v = parseInt(localStorage.getItem(LAST_BACKUP_KEY) || '0', 10);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export function shouldShowBackupReminder(characterCount) {
  if (!characterCount || characterCount === 0) return false;
  const now = Date.now();
  const dismissedAt = parseInt(localStorage.getItem(REMINDER_DISMISSED_KEY) || '0', 10);
  // Se o usuário dispensou nas últimas 48h, não incomoda
  if (dismissedAt && now - dismissedAt < 2 * 24 * 60 * 60 * 1000) return false;

  const lastBackup = getLastBackupTimestamp();
  const lastEdit = parseInt(localStorage.getItem(LAST_EDIT_KEY) || '0', 10);

  if (!lastBackup) {
    // Nunca guardou uma cópia e já tem fichas editadas
    return true;
  }
  if (now - lastBackup >= REMINDER_INTERVAL_MS && lastEdit > lastBackup) {
    return true;
  }
  return false;
}

// --- Templates ---

export async function getAllTemplates() {
  const list = await txRequest(STORE_TEMPLATES, 'readonly', (s) => s.getAll());
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getTemplate(id) {
  return txRequest(STORE_TEMPLATES, 'readonly', (s) => s.get(id));
}

export async function saveTemplate(template) {
  const now = Date.now();
  const record = {
    ...template,
    createdAt: template.createdAt || now,
    updatedAt: now,
  };
  await txRequest(STORE_TEMPLATES, 'readwrite', (s) => s.put(record));
  return record;
}

export async function deleteTemplate(id) {
  await txRequest(STORE_TEMPLATES, 'readwrite', (s) => s.delete(id));
}

// --- Characters ---

export async function getAllCharacters() {
  const list = await txRequest(STORE_CHARACTERS, 'readonly', (s) => s.getAll());
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getCharacter(id) {
  return txRequest(STORE_CHARACTERS, 'readonly', (s) => s.get(id));
}

export async function saveCharacter(character) {
  const now = Date.now();
  const record = {
    ...character,
    createdAt: character.createdAt || now,
    updatedAt: now,
  };
  await txRequest(STORE_CHARACTERS, 'readwrite', (s) => s.put(record));
  recordSheetEdit();
  return record;
}

export async function deleteCharacter(id) {
  await txRequest(STORE_CHARACTERS, 'readwrite', (s) => s.delete(id));
}

// --- Base64 helpers for ArrayBuffer ---

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// --- Backup Export / Import ("Guardar na gaveta") ---

export async function exportFullBackup() {
  const [templates, characters] = await Promise.all([getAllTemplates(), getAllCharacters()]);
  const serializedTemplates = templates.map((t) => {
    const { pdfData, ...rest } = t;
    return {
      ...rest,
      pdfBase64: arrayBufferToBase64(pdfData),
    };
  });

  return {
    format: 'fichas-rpg-open-backup',
    version: 2,
    type: 'full-backup',
    _readme:
      'Arquivo aberto e legivel do Fichas RPG. Contem todos os seus modelos (templates) e personagens (characters). Pode ser aberto em qualquer editor de texto ou reimportado no app.',
    exportedAt: new Date().toISOString(),
    exportedAtMs: Date.now(),
    templates: serializedTemplates,
    characters,
  };
}

export async function exportCharacterBackup(characterId) {
  const character = await getCharacter(characterId);
  if (!character) throw new Error('Personagem não encontrado.');
  const template = await getTemplate(character.templateId);
  return {
    format: 'fichas-rpg-open-backup',
    version: 2,
    type: 'character-backup',
    _readme: 'Ficha individual exportada pelo Fichas RPG em formato aberto JSON.',
    exportedAt: new Date().toISOString(),
    exportedAtMs: Date.now(),
    templateName: template?.name || 'Desconhecido',
    templateSystem: template?.system || '',
    character,
  };
}

/**
 * Gera um único arquivo .html autocontido ("fotocópia da ficha"):
 * - Legível e imprimível em qualquer navegador daqui a 20 anos (sem internet ou app)
 * - Embute o JSON completo em <script id="fichas-rpg-backup-data"> para poder reimportar no app!
 */
export async function exportSelfContainedHtmlBackup() {
  const backup = await exportFullBackup();
  const tplMap = new Map(backup.templates.map((t) => [t.id, t]));

  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const charSections = backup.characters
    .map((c) => {
      const tpl = tplMap.get(c.templateId);
      const fieldMeta = new Map((tpl?.fields || []).map((f) => [f.id, f]));
      const rows = Object.entries(c.values || {})
        .filter(([, v]) => v !== '' && v !== false && v !== null && v !== undefined)
        .map(([fid, v]) => {
          const meta = fieldMeta.get(fid);
          const label = meta?.name || fid;
          if (typeof v === 'string' && v.startsWith('data:image/')) {
            return `<div class="field-row"><strong>${esc(label)}:</strong><br><img class="portrait" src="${v}" alt="${esc(label)}"></div>`;
          }
          const display = typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v);
          return `<div class="field-row"><strong>${esc(label)}:</strong> <span>${esc(display).replace(/\n/g, '<br>')}</span></div>`;
        })
        .join('');

      const ses = c.session;
      const sesHtml = ses
        ? `<div class="session-box">
             <strong>Status:</strong> PV ${ses.hp?.current ?? 0}/${ses.hp?.max ?? 0} • PM/PE ${ses.mp?.current ?? 0}/${ses.mp?.max ?? 0} • Sanidade ${ses.san?.current ?? 0}/${ses.san?.max ?? 0}
             ${ses.conditions?.length ? `<br><strong>Condições:</strong> ${esc(ses.conditions.join(', '))}` : ''}
             ${ses.notes ? `<br><strong>Anotações:</strong><pre>${esc(ses.notes)}</pre>` : ''}
           </div>`
        : '';

      return `
        <section class="sheet-card">
          <h2>${esc(c.name || 'Sem nome')}</h2>
          <p class="meta">${esc(tpl?.system || 'RPG')} — ${esc(tpl?.name || '')}${c.campaign ? ` • Campanha: ${esc(c.campaign)}` : ''}</p>
          ${sesHtml}
          <div class="fields-grid">${rows || '<p class="muted">Nenhum campo preenchido.</p>'}</div>
        </section>`;
    })
    .join('\n');

  // Escapa </script> dentro do JSON embutido
  const safeJson = JSON.stringify(backup).replace(/<\/script/gi, '<\\/script');

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Fichas RPG — Cópia da Gaveta (${backup.exportedAt.slice(0, 10)})</title>
<style>
  body { font-family: Georgia, 'Segoe UI', serif; max-width: 860px; margin: 24px auto; padding: 0 16px; color: #1c1917; background: #fafaf9; line-height: 1.5; }
  header { border-bottom: 2px solid #292524; padding-bottom: 12px; margin-bottom: 24px; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  .meta, .muted { color: #57534e; font-size: 13px; margin: 0 0 12px; }
  .sheet-card { background: #fff; border: 1px solid #d6d3d1; border-radius: 8px; padding: 18px; margin-bottom: 20px; page-break-inside: avoid; }
  .sheet-card h2 { margin: 0 0 4px; font-size: 20px; }
  .session-box { background: #f5f5f4; border-left: 3px solid #78716c; padding: 10px 12px; margin: 12px 0; font-size: 13px; }
  .fields-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px 16px; margin-top: 12px; }
  .field-row { font-size: 14px; border-bottom: 1px dotted #e7e5e4; padding-bottom: 4px; }
  .portrait { max-width: 160px; max-height: 160px; border-radius: 6px; margin-top: 4px; }
  pre { white-space: pre-wrap; font-family: inherit; margin: 4px 0 0; }
  @media print { body { background: #fff; } .no-print { display: none; } }
</style>
</head>
<body>
<header>
  <h1>🎲 Fichas RPG — Cópia Guardada na Gaveta</h1>
  <p class="meta">Gerado em ${esc(backup.exportedAt)} • ${backup.characters.length} personagem(ns) • ${backup.templates.length} modelo(s)</p>
  <p class="muted no-print">Este arquivo funciona offline em qualquer navegador e também pode ser reimportado direto no app Fichas RPG.</p>
</header>
${charSections || '<p>Nenhum personagem salvo nesta cópia.</p>'}
<script type="application/json" id="fichas-rpg-backup-data">${safeJson}</script>
</body>
</html>`;
}

export function extractBackupPayloadFromText(text) {
  const trimmed = String(text || '').trim();
  if (trimmed.startsWith('<')) {
    const match = trimmed.match(/<script[^>]*id="fichas-rpg-backup-data"[^>]*>([\s\S]*?)<\/script>/i);
    if (!match) {
      throw new Error('Este arquivo HTML não contém dados de backup do Fichas RPG.');
    }
    return JSON.parse(match[1]);
  }
  return JSON.parse(trimmed);
}

export async function importBackupJson(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Arquivo de backup inválido.');
  }

  if (payload.type === 'character-backup' && payload.character) {
    const template = await getTemplate(payload.character.templateId);
    if (!template) {
      throw new Error(
        `O modelo "${payload.templateName || payload.character.templateId}" não existe neste navegador. Restaure uma cópia completa da gaveta primeiro.`
      );
    }
    const importedChar = {
      ...payload.character,
      id: generateId('char'),
      updatedAt: Date.now(),
    };
    await saveCharacter(importedChar);
    return { templatesImported: 0, charactersImported: 1 };
  }

  if (payload.type === 'full-backup' || Array.isArray(payload.templates)) {
    let templatesImported = 0;
    let charactersImported = 0;

    if (Array.isArray(payload.templates)) {
      for (const t of payload.templates) {
        if (!t.id || !t.pdfBase64) continue;
        const { pdfBase64, ...rest } = t;
        await saveTemplate({
          ...rest,
          pdfData: base64ToArrayBuffer(pdfBase64),
        });
        templatesImported++;
      }
    }

    if (Array.isArray(payload.characters)) {
      for (const c of payload.characters) {
        if (!c.id || !c.templateId) continue;
        await saveCharacter(c);
        charactersImported++;
      }
    }

    return { templatesImported, charactersImported };
  }

  throw new Error('Formato de backup não reconhecido.');
}

export function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, filename);
}

export function downloadHtml(htmlString, filename) {
  const blob = new Blob([htmlString], { type: 'text/html;charset=utf-8' });
  downloadBlob(blob, filename);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
