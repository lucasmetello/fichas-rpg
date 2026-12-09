/**
 * Backup em nuvem do próprio usuário (100% gratuito, sem backend):
 *  1) File System Access API (salva/abre .json direto em pasta sincronizada com Drive/OneDrive)
 *  2) GitHub Gist privado (usando Personal Access Token do próprio usuário)
 */

import { exportFullBackup, importBackupJson } from './db.js';

const GIST_CFG_KEY = 'fichas_rpg_gist_cfg';

export function getGistConfig() {
  try {
    return JSON.parse(localStorage.getItem(GIST_CFG_KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveGistConfig({ token, gistId }) {
  localStorage.setItem(
    GIST_CFG_KEY,
    JSON.stringify({
      token: (token || '').trim(),
      gistId: (gistId || '').trim(),
    })
  );
}

export function isFileSystemAccessSupported() {
  return typeof window.showSaveFilePicker === 'function' && typeof window.showOpenFilePicker === 'function';
}

export async function saveBackupToSyncedFile() {
  if (!isFileSystemAccessSupported()) {
    throw new Error('Seu navegador não suporta acesso direto a arquivos locais (use Chrome ou Edge no desktop).');
  }
  const backup = await exportFullBackup();
  const handle = await window.showSaveFilePicker({
    suggestedName: 'fichas-rpg-backup.json',
    types: [
      {
        description: 'Backup Fichas RPG (.json)',
        accept: { 'application/json': ['.json'] },
      },
    ],
  });
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(backup, null, 2));
  await writable.close();
  return {
    templates: backup.templates.length,
    characters: backup.characters.length,
    filename: handle.name,
  };
}

export async function loadBackupFromSyncedFile() {
  if (!isFileSystemAccessSupported()) {
    throw new Error('Seu navegador não suporta acesso direto a arquivos locais (use Chrome ou Edge no desktop).');
  }
  const [handle] = await window.showOpenFilePicker({
    types: [
      {
        description: 'Backup Fichas RPG (.json)',
        accept: { 'application/json': ['.json'] },
      },
    ],
    multiple: false,
  });
  const file = await handle.getFile();
  const text = await file.text();
  const payload = JSON.parse(text);
  return importBackupJson(payload);
}

export async function pushBackupToGist(token, gistId = '') {
  const cleanToken = (token || '').trim();
  if (!cleanToken) throw new Error('Informe um GitHub Personal Access Token com permissão "gist".');

  const backup = await exportFullBackup();
  const content = JSON.stringify(backup);
  const cleanId = (gistId || '').trim();

  const endpoint = cleanId ? `https://api.github.com/gists/${encodeURIComponent(cleanId)}` : 'https://api.github.com/gists';
  const method = cleanId ? 'PATCH' : 'POST';

  const res = await fetch(endpoint, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description: 'Fichas RPG — Grimório Local (Backup)',
      public: false,
      files: {
        'fichas-rpg-backup.json': { content },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Erro do GitHub (${res.status}): ${errText.slice(0, 140)}`);
  }

  const data = await res.json();
  saveGistConfig({ token: cleanToken, gistId: data.id });
  return {
    gistId: data.id,
    htmlUrl: data.html_url,
    templates: backup.templates.length,
    characters: backup.characters.length,
  };
}

export async function pullBackupFromGist(token, gistId) {
  const cleanToken = (token || '').trim();
  const cleanId = (gistId || '').trim();
  if (!cleanId) throw new Error('Informe o ID do Gist para restaurar.');

  const headers = { Accept: 'application/vnd.github+json' };
  if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cleanId)}`, { headers });
  if (!res.ok) {
    throw new Error(`Não foi possível ler o Gist (${res.status}). Verifique o ID e o Token.`);
  }

  const data = await res.json();
  const fileObj =
    data.files?.['fichas-rpg-backup.json'] ||
    Object.values(data.files || {}).find((f) => f.filename?.endsWith('.json'));

  if (!fileObj) throw new Error('Nenhum arquivo .json encontrado nesse Gist.');

  let rawJson = fileObj.content;
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await fetch(fileObj.raw_url);
    rawJson = await rawRes.text();
  }

  const payload = JSON.parse(rawJson);
  saveGistConfig({ token: cleanToken, gistId: cleanId });
  return importBackupJson(payload);
}
