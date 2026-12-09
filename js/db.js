const DB_NAME = 'fichas-rpg-db';
const DB_VERSION = 1;
const STORE_TEMPLATES = 'templates';
const STORE_CHARACTERS = 'characters';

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

// --- Backup Export / Import ---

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
    version: 1,
    type: 'full-backup',
    exportedAt: Date.now(),
    templates: serializedTemplates,
    characters,
  };
}

export async function exportCharacterBackup(characterId) {
  const character = await getCharacter(characterId);
  if (!character) throw new Error('Personagem não encontrado.');
  const template = await getTemplate(character.templateId);
  return {
    version: 1,
    type: 'character-backup',
    exportedAt: Date.now(),
    templateName: template?.name || 'Desconhecido',
    templateSystem: template?.system || '',
    character,
  };
}

export async function importBackupJson(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Arquivo de backup inválido.');
  }

  if (payload.type === 'character-backup' && payload.character) {
    const template = await getTemplate(payload.character.templateId);
    if (!template) {
      throw new Error(
        `O modelo "${payload.templateName || payload.character.templateId}" não existe neste navegador. Importe o backup completo ou o modelo primeiro.`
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
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
