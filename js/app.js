import {
  getAllTemplates,
  getAllCharacters,
  getTemplate,
  getCharacter,
  saveTemplate,
  saveCharacter,
  deleteTemplate,
  deleteCharacter,
  exportFullBackup,
  exportSelfContainedHtmlBackup,
  extractBackupPayloadFromText,
  importBackupJson,
  downloadJson,
  downloadHtml,
  generateId,
  requestPersistentStorage,
  recordBackupDone,
  dismissBackupReminder,
  getLastBackupTimestamp,
  shouldShowBackupReminder,
} from './db.js';
import { extractPdfTemplate } from './pdf.js';
import { createSheetView } from './sheetView.js';
import { createTemplateEditor } from './templateEditor.js';
import { STARTER_CATALOG } from './starterTemplates.js';
import { createShareUrl, parseShareHash, renderQrToCanvas } from './share.js';
import { createTutorial } from './tutorial.js';

const THEME_STORAGE_KEY = 'fichas_rpg_theme';

const viewHome = document.getElementById('view-home');
const viewPrep = document.getElementById('view-prep');
const panelCharacters = document.getElementById('panel-characters');
const panelTemplates = document.getElementById('panel-templates');
const countTemplatesEl = document.getElementById('count-templates');
const homeFiltersBar = document.getElementById('home-filters-bar');
const searchInput = document.getElementById('search-input');
const filterSystemSelect = document.getElementById('filter-system');
const filterCampaignSelect = document.getElementById('filter-campaign');
const toastContainer = document.getElementById('toast-container');
const themeSelect = document.getElementById('select-theme');
const reminderBanner = document.getElementById('backup-reminder-banner');
const storageStatusBox = document.getElementById('storage-status-box');
const tutorial = createTutorial();

let templates = [];
let characters = [];
let selectedPdfFile = null;

function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

// --- Theme Management ---

function applyTheme(theme) {
  const valid = ['dark', 'light', 'medieval', 'horror', 'cyberpunk'].includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = valid;
  if (themeSelect) themeSelect.value = valid;
  localStorage.setItem(THEME_STORAGE_KEY, valid);
}

applyTheme(localStorage.getItem(THEME_STORAGE_KEY) || 'dark');
if (themeSelect) {
  themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));
}

// --- Persistent Storage & Service Worker (100% Offline) ---

async function initPersistentStorage() {
  const info = await requestPersistentStorage();
  if (!storageStatusBox) return;
  const usageStr = info.usageMB ? ` (${info.usageMB} MB usados)` : '';
  if (info.persisted) {
    storageStatusBox.textContent = `🔒 Armazenamento persistente ativo${usageStr}. O navegador não apagará suas fichas sozinho.`;
  } else if (info.supported) {
    storageStatusBox.textContent = `💾 Dados salvos localmente${usageStr}. Guarde uma cópia na gaveta periodicamente.`;
  } else {
    storageStatusBox.textContent = '💾 Dados salvos localmente no navegador. Guarde uma cópia na gaveta periodicamente.';
  }
}

let deferredInstallPrompt = null;
const btnInstallPwa = document.getElementById('btn-install-pwa');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstallPwa) btnInstallPwa.classList.remove('hidden');
});

if (btnInstallPwa) {
  btnInstallPwa.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('App instalado para uso offline!', 'success');
      btnInstallPwa.classList.add('hidden');
    }
    deferredInstallPrompt = null;
  });
}

if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker não registrado:', err);
    });
  });
}

// --- Sheet View & Template Editor ---

const sheetView = createSheetView({
  onBack: async () => {
    viewHome.classList.remove('hidden');
    await refreshHome();
  },
  onOpenEditor: async (templateId, returnCharId) => {
    const tpl = await getTemplate(templateId);
    if (!tpl) {
      showToast('Modelo não encontrado.', 'error');
      viewHome.classList.remove('hidden');
      return;
    }
    await templateEditor.open(tpl, returnCharId);
  },
  onShare: async (char, tpl) => {
    await openShareModal(char, tpl);
  },
  onToast: showToast,
});

const templateEditor = createTemplateEditor({
  onBack: async (returnCharId) => {
    await refreshHome();
    if (returnCharId) {
      const char = await getCharacter(returnCharId);
      const tpl = char ? await getTemplate(char.templateId) : null;
      if (char && tpl) {
        viewHome.classList.add('hidden');
        viewPrep.classList.add('hidden');
        await sheetView.open(char, tpl);
        return;
      }
    }
    viewPrep.classList.remove('hidden');
    viewHome.classList.add('hidden');
  },
  onToast: showToast,
});

// --- Home & Preparation Rendering ---

function getCharacterPortrait(char, tpl) {
  if (!char?.values) return '';
  if (tpl?.fields) {
    for (const f of tpl.fields) {
      if (f.type === 'image') {
        const val = char.values[f.id];
        if (typeof val === 'string' && val.startsWith('data:image/')) return val;
      }
    }
  }
  for (const val of Object.values(char.values)) {
    if (typeof val === 'string' && val.startsWith('data:image/')) return val;
  }
  return '';
}

async function refreshHome() {
  [templates, characters] = await Promise.all([getAllTemplates(), getAllCharacters()]);
  if (countTemplatesEl) countTemplatesEl.textContent = String(templates.length);
  updateBackupReminder();
  populateFilters();
  renderLists();
}

function updateBackupReminder() {
  if (!reminderBanner) return;
  const show = shouldShowBackupReminder(characters.length);
  reminderBanner.classList.toggle('hidden', !show);
}

function populateFilters() {
  const hasChars = characters.length > 0;
  homeFiltersBar.classList.toggle('hidden', !hasChars);

  const curSys = filterSystemSelect.value;
  const systems = [...new Set(templates.map((t) => t.system).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR')
  );
  filterSystemSelect.innerHTML = '<option value="">Todos os sistemas</option>';
  for (const sys of systems) {
    const opt = document.createElement('option');
    opt.value = sys;
    opt.textContent = sys;
    filterSystemSelect.appendChild(opt);
  }
  if (systems.includes(curSys)) filterSystemSelect.value = curSys;
  filterSystemSelect.classList.toggle('hidden', systems.length <= 1);

  const curCamp = filterCampaignSelect.value;
  const campaigns = [...new Set(characters.map((c) => c.campaign).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR')
  );
  filterCampaignSelect.innerHTML = '<option value="">Todas as campanhas</option>';
  for (const camp of campaigns) {
    const opt = document.createElement('option');
    opt.value = camp;
    opt.textContent = camp;
    filterCampaignSelect.appendChild(opt);
  }
  if (campaigns.includes(curCamp)) filterCampaignSelect.value = curCamp;
  filterCampaignSelect.classList.toggle('hidden', campaigns.length === 0);
}

function renderLists() {
  const q = searchInput.value.trim().toLowerCase();
  const sysFilter = filterSystemSelect.value;
  const campFilter = filterCampaignSelect.value;
  const templateMap = new Map(templates.map((t) => [t.id, t]));

  // Characters (Pilha de fichas)
  const filteredChars = characters.filter((c) => {
    const tpl = templateMap.get(c.templateId);
    const sys = tpl?.system || '';
    if (sysFilter && sys !== sysFilter) return false;
    if (campFilter && (c.campaign || '') !== campFilter) return false;
    if (!q) return true;
    const tagsStr = (c.tags || []).join(' ').toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.campaign || '').toLowerCase().includes(q) ||
      tagsStr.includes(q) ||
      sys.toLowerCase().includes(q) ||
      (tpl?.name || '').toLowerCase().includes(q)
    );
  });

  panelCharacters.innerHTML = '';
  if (filteredChars.length === 0) {
    const hasTemplates = templates.length > 0;
    panelCharacters.innerHTML = `
      <div class="empty-state">
        <h3>${hasTemplates ? 'Nenhuma ficha encontrada' : 'Sua mesa está pronta'}</h3>
        <p>${
          hasTemplates
            ? 'Crie uma nova ficha para começar a jogar.'
            : 'Escolha um modelo pronto offline ou importe qualquer ficha em PDF para começar.'
        }</p>
        <div class="toolbar-group" style="justify-content:center">
          ${
            hasTemplates
              ? '<button class="btn btn-primary" id="empty-cta-btn">+ Nova Ficha</button>'
              : '<button class="btn btn-primary" id="empty-gallery-btn">✨ Escolher Modelo Pronto</button><button class="btn btn-secondary" id="empty-cta-btn">+ Importar PDF</button><button class="btn btn-ghost" id="empty-tutorial-btn">📖 Como funciona?</button>'
          }
        </div>
      </div>
    `;
    document.getElementById('empty-cta-btn').addEventListener('click', () => {
      if (hasTemplates) openNewCharModal();
      else openModal('modal-import-pdf');
    });
    const galBtn = document.getElementById('empty-gallery-btn');
    if (galBtn) galBtn.addEventListener('click', openGalleryModal);
    const tutEmptyBtn = document.getElementById('empty-tutorial-btn');
    if (tutEmptyBtn) tutEmptyBtn.addEventListener('click', () => tutorial.open(0));
  } else {
    for (const char of filteredChars) {
      const tpl = templateMap.get(char.templateId);
      const portrait = getCharacterPortrait(char, tpl);
      const tagsHtml = [
        char.campaign ? `<span class="tag-pill tag-campaign">${escapeHtml(char.campaign)}</span>` : '',
        ...(char.tags || []).map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`),
      ]
        .filter(Boolean)
        .join('');

      const card = document.createElement('article');
      card.className = 'card card-clickable';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Abrir ficha ${char.name || 'Sem nome'}`);
      card.innerHTML = `
        <div class="card-header-with-avatar">
          ${
            portrait
              ? `<img class="card-avatar" src="${portrait}" alt="${escapeHtml(char.name)}" />`
              : `<div class="card-avatar card-avatar-placeholder">${escapeHtml((char.name || '?').slice(0, 2).toUpperCase())}</div>`
          }
          <div class="card-header-info">
            <div class="card-top">
              <h3 class="card-title">${escapeHtml(char.name || 'Sem nome')}</h3>
              <span class="pill">${escapeHtml(tpl?.system || 'Sem modelo')}</span>
            </div>
            <div class="card-meta">
              <span>${escapeHtml(tpl?.name || '—')}</span>
              <span>•</span>
              <span>${formatDate(char.updatedAt)}</span>
            </div>
          </div>
        </div>
        ${tagsHtml ? `<div class="tag-row">${tagsHtml}</div>` : ''}
        <div class="card-actions">
          <button class="btn btn-primary btn-sm" data-act="open">Abrir</button>
          <button class="btn btn-ghost btn-sm" data-act="duplicate" title="Duplicar personagem">Duplicar</button>
          <button class="btn btn-ghost btn-sm card-del-btn" data-act="delete" title="Excluir personagem">Excluir</button>
        </div>
      `;

      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openCharacter(char.id);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCharacter(char.id);
        }
      });

      card.querySelector('[data-act="open"]').addEventListener('click', () => openCharacter(char.id));
      card.querySelector('[data-act="duplicate"]').addEventListener('click', async () => {
        const copy = {
          ...JSON.parse(JSON.stringify(char)),
          id: generateId('char'),
          name: `${char.name} (cópia)`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await saveCharacter(copy);
        showToast('Ficha duplicada!', 'success');
        await refreshHome();
      });
      card.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        if (!confirm(`Excluir a ficha "${char.name}"? Essa ação não pode ser desfeita.`)) return;
        await deleteCharacter(char.id);
        showToast('Ficha excluída.');
        await refreshHome();
      });

      panelCharacters.appendChild(card);
    }
  }

  // Templates (Modo Preparação)
  panelTemplates.innerHTML = '';
  if (templates.length === 0) {
    panelTemplates.innerHTML = `
      <div class="empty-state">
        <h3>Nenhum modelo na preparação</h3>
        <p>Importe uma ficha em PDF ou adicione um modelo pronto offline.</p>
        <div class="toolbar-group" style="justify-content:center">
          <button class="btn btn-primary" id="empty-tpl-btn">+ Importar PDF</button>
          <button class="btn btn-secondary" id="empty-tpl-gallery-btn">✨ Modelos Prontos</button>
        </div>
      </div>
    `;
    document.getElementById('empty-tpl-btn').addEventListener('click', () => openModal('modal-import-pdf'));
    document.getElementById('empty-tpl-gallery-btn').addEventListener('click', openGalleryModal);
  } else {
    for (const tpl of templates) {
      const charCount = characters.filter((c) => c.templateId === tpl.id).length;
      const card = document.createElement('article');
      card.className = 'card';
      card.innerHTML = `
        <div class="card-top">
          <h3 class="card-title">${escapeHtml(tpl.name)}</h3>
          <span class="pill">${escapeHtml(tpl.system)}</span>
        </div>
        <div class="card-meta">
          <span>${tpl.pageCount} pág.</span>
          <span>•</span>
          <span>${tpl.fields.length} campos</span>
          <span>•</span>
          <span>${charCount} ${charCount === 1 ? 'ficha' : 'fichas'}</span>
        </div>
        <div class="card-actions">
          <button class="btn btn-primary btn-sm" data-act="new-char">+ Nova Ficha</button>
          <button class="btn btn-secondary btn-sm" data-act="edit">Consertar Campos</button>
          <button class="btn btn-danger btn-sm" data-act="delete">Excluir</button>
        </div>
      `;

      card.querySelector('[data-act="new-char"]').addEventListener('click', () => openNewCharModal(tpl.id));
      card.querySelector('[data-act="edit"]').addEventListener('click', async () => {
        const fresh = await getTemplate(tpl.id);
        if (!fresh) return;
        viewPrep.classList.add('hidden');
        viewHome.classList.add('hidden');
        await templateEditor.open(fresh);
      });
      card.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        const msg =
          charCount > 0
            ? `Excluir o modelo "${tpl.name}"? Existem ${charCount} ficha(s) vinculadas a ele.`
            : `Excluir o modelo "${tpl.name}"?`;
        if (!confirm(msg)) return;
        await deleteTemplate(tpl.id);
        showToast('Modelo excluído.');
        await refreshHome();
      });

      panelTemplates.appendChild(card);
    }
  }
}

async function openCharacter(charId) {
  const char = await getCharacter(charId);
  if (!char) return showToast('Ficha não encontrada.', 'error');
  const tpl = await getTemplate(char.templateId);
  if (!tpl) return showToast('O modelo desta ficha foi removido.', 'error');
  viewHome.classList.add('hidden');
  viewPrep.classList.add('hidden');
  await sheetView.open(char, tpl);
}

// --- Filters ---

searchInput.addEventListener('input', renderLists);
filterSystemSelect.addEventListener('change', renderLists);
filterCampaignSelect.addEventListener('change', renderLists);

// --- Modals & Menus ---

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

document.querySelectorAll('.modal-close').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
});

// Home "Mais" menu & Tutorial
document.getElementById('btn-home-more').addEventListener('click', () => openModal('modal-home-more'));
document.getElementById('btn-open-tutorial').addEventListener('click', () => tutorial.open(0));
document.getElementById('menu-open-tutorial').addEventListener('click', () => {
  closeModal('modal-home-more');
  tutorial.open(0);
});
document.getElementById('sheet-btn-tutorial').addEventListener('click', () => {
  closeModal('modal-sheet-more');
  tutorial.open(1);
});

document.getElementById('menu-open-prep').addEventListener('click', () => {
  closeModal('modal-home-more');
  viewHome.classList.add('hidden');
  viewPrep.classList.remove('hidden');
});

document.getElementById('menu-open-gallery').addEventListener('click', () => {
  closeModal('modal-home-more');
  openGalleryModal();
});

document.getElementById('prep-btn-back').addEventListener('click', async () => {
  viewPrep.classList.add('hidden');
  viewHome.classList.remove('hidden');
  await refreshHome();
});

// --- Guardar na gaveta & Lembrete Gentil ---

function openGavetaModal() {
  const lastEl = document.getElementById('gaveta-last-backup');
  const ts = getLastBackupTimestamp();
  lastEl.textContent = ts
    ? `Última cópia guardada em ${formatDate(ts)}.`
    : 'Você ainda não guardou uma cópia neste dispositivo.';
  openModal('modal-gaveta');
}

document.getElementById('btn-open-drawer-backup').addEventListener('click', openGavetaModal);
document.getElementById('btn-reminder-backup').addEventListener('click', openGavetaModal);
document.getElementById('btn-reminder-dismiss').addEventListener('click', () => {
  dismissBackupReminder();
  reminderBanner.classList.add('hidden');
});

document.getElementById('btn-gaveta-json').addEventListener('click', async () => {
  try {
    const backup = await exportFullBackup();
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadJson(backup, `fichas-rpg-gaveta_${dateStr}.json`);
    recordBackupDone();
    updateBackupReminder();
    closeModal('modal-gaveta');
    showToast(
      `Cópia JSON guardada (${backup.characters.length} ficha(s), ${backup.templates.length} modelo(s)).`,
      'success'
    );
  } catch (err) {
    console.error(err);
    showToast('Erro ao gerar cópia JSON.', 'error');
  }
});

document.getElementById('btn-gaveta-html').addEventListener('click', async () => {
  try {
    const html = await exportSelfContainedHtmlBackup();
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadHtml(html, `fichas-rpg-fotocopia_${dateStr}.html`);
    recordBackupDone();
    updateBackupReminder();
    closeModal('modal-gaveta');
    showToast('Fotocópia HTML autocontida baixada!', 'success');
  } catch (err) {
    console.error(err);
    showToast('Erro ao gerar fotocópia HTML.', 'error');
  }
});

// Restaurar da gaveta (.json ou .html autocontido)
const inputImportBackup = document.getElementById('input-import-backup');
document.getElementById('btn-import-backup').addEventListener('click', () => {
  closeModal('modal-home-more');
  inputImportBackup.value = '';
  inputImportBackup.click();
});

inputImportBackup.addEventListener('change', async () => {
  const file = inputImportBackup.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const payload = extractBackupPayloadFromText(text);
    const { templatesImported, charactersImported } = await importBackupJson(payload);
    await refreshHome();
    showToast(
      `Restaurado da gaveta: ${charactersImported} ficha(s) e ${templatesImported} modelo(s).`,
      'success'
    );
  } catch (err) {
    console.error(err);
    showToast(err.message || 'Não foi possível restaurar esse arquivo.', 'error');
  }
});

// --- Starter Templates Gallery ---

function openGalleryModal() {
  const listEl = document.getElementById('gallery-list');
  listEl.innerHTML = '';
  for (const item of STARTER_CATALOG) {
    const card = document.createElement('div');
    card.className = 'gallery-card';
    card.innerHTML = `
      <div class="card-top">
        <strong>${escapeHtml(item.name)}</strong>
        <span class="pill">${escapeHtml(item.badge)}</span>
      </div>
      <p class="muted small">${escapeHtml(item.description)}</p>
      <button type="button" class="btn btn-primary btn-sm">Usar este modelo</button>
    `;
    const btn = card.querySelector('button');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Preparando...';
      try {
        const tpl = await item.build();
        await saveTemplate(tpl);
        await refreshHome();
        closeModal('modal-gallery');
        showToast(`Modelo "${tpl.name}" pronto para usar!`, 'success');
        if (characters.length === 0) {
          openNewCharModal(tpl.id);
        }
      } catch (err) {
        console.error(err);
        showToast('Erro ao gerar modelo pronto.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Usar este modelo';
      }
    });
    listEl.appendChild(card);
  }
  openModal('modal-gallery');
}

document.getElementById('btn-open-gallery').addEventListener('click', openGalleryModal);

// --- Emprestar Ficha (URL + QR Code Offline) ---

async function openShareModal(char, tpl) {
  const urlInput = document.getElementById('share-url-input');
  const qrCanvas = document.getElementById('share-qr-canvas');
  const warnEl = document.getElementById('share-warning');

  try {
    const { url, strippedImages, length } = await createShareUrl(char, tpl);
    urlInput.value = url;

    const warnings = [];
    if (strippedImages > 0) warnings.push('Imagens/retratos foram omitidos do link para caber no QR Code.');
    if (length > 2600) warnings.push('Ficha longa: se o QR ficar denso, copie e envie o link direto.');
    if (warnings.length) {
      warnEl.textContent = warnings.join(' ');
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }

    openModal('modal-share');
    try {
      await renderQrToCanvas(qrCanvas, url);
    } catch (qrErr) {
      console.warn('QR não gerado:', qrErr);
      warnEl.textContent = 'Ficha grande demais para QR Code — use o botão Copiar para enviar o link.';
      warnEl.classList.remove('hidden');
    }
  } catch (err) {
    console.error(err);
    showToast('Erro ao gerar link da ficha.', 'error');
  }
}

document.getElementById('btn-copy-share-url').addEventListener('click', async () => {
  const urlInput = document.getElementById('share-url-input');
  try {
    await navigator.clipboard.writeText(urlInput.value);
    showToast('Link copiado!', 'success');
  } catch {
    urlInput.select();
    document.execCommand('copy');
    showToast('Link copiado!', 'success');
  }
});

async function checkIncomingShareHash() {
  if (!window.location.hash.startsWith('#share=')) return;
  try {
    const shared = await parseShareHash(window.location.hash);
    if (!shared) return;
    history.replaceState(null, '', window.location.pathname + window.location.search);

    const allTpls = await getAllTemplates();
    let matchedTpl = allTpls.find((t) => t.id === shared.tId);
    if (!matchedTpl && shared.tName) {
      matchedTpl = allTpls.find((t) => t.name === shared.tName && t.system === shared.tSys);
    }
    if (!matchedTpl && allTpls.length > 0) {
      matchedTpl = allTpls[0];
    }

    if (!matchedTpl) {
      showToast(
        `Ficha "${shared.c.name}" recebida, mas você precisa importar o modelo "${shared.tName || 'correspondente'}" primeiro.`,
        'error'
      );
      return;
    }

    if (!confirm(`Abrir uma cópia da ficha "${shared.c.name}" usando o modelo "${matchedTpl.name}"?`)) {
      return;
    }

    const imported = await saveCharacter({
      id: generateId('char'),
      templateId: matchedTpl.id,
      name: shared.c.name || 'Ficha Emprestada',
      campaign: shared.c.campaign || '',
      tags: shared.c.tags || [],
      values: shared.c.values || {},
      session: shared.c.session || undefined,
      macros: shared.c.macros || [],
    });

    await refreshHome();
    showToast(`Ficha "${imported.name}" adicionada!`, 'success');
    await openCharacter(imported.id);
  } catch (err) {
    console.error(err);
    showToast('Não foi possível abrir o link da ficha.', 'error');
  }
}

// --- Import PDF Modal ---

const dropzone = document.getElementById('pdf-dropzone');
const inputPdfFile = document.getElementById('input-pdf-file');
const pdfFileNameEl = document.getElementById('pdf-file-name');
const importNameInput = document.getElementById('import-tpl-name');
const importSystemInput = document.getElementById('import-tpl-system');
const importProgressEl = document.getElementById('import-pdf-progress');
const btnSubmitImport = document.getElementById('btn-submit-import-pdf');

function handlePdfSelection(file) {
  if (!file || !file.name.toLowerCase().endsWith('.pdf')) {
    showToast('Selecione um arquivo .pdf válido.', 'error');
    return;
  }
  selectedPdfFile = file;
  pdfFileNameEl.textContent = `Selecionado: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  if (!importNameInput.value.trim()) {
    importNameInput.value = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
  }
}

document.getElementById('btn-open-import-pdf').addEventListener('click', () => {
  selectedPdfFile = null;
  inputPdfFile.value = '';
  pdfFileNameEl.textContent = 'Suporta PDFs editáveis (AcroForms) ou fichas estáticas';
  importNameInput.value = '';
  importSystemInput.value = '';
  importProgressEl.classList.add('hidden');
  openModal('modal-import-pdf');
});

dropzone.addEventListener('click', () => inputPdfFile.click());
inputPdfFile.addEventListener('change', () => handlePdfSelection(inputPdfFile.files[0]));
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  handlePdfSelection(e.dataTransfer.files[0]);
});

document.getElementById('form-import-pdf').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selectedPdfFile) {
    showToast('Escolha um arquivo PDF primeiro.', 'error');
    return;
  }

  btnSubmitImport.disabled = true;
  importProgressEl.classList.remove('hidden');

  try {
    const arrayBuffer = await selectedPdfFile.arrayBuffer();
    const { pageCount, pageAspects, fields } = await extractPdfTemplate(arrayBuffer);

    const newTpl = {
      id: generateId('tpl'),
      name: importNameInput.value.trim() || selectedPdfFile.name,
      system: importSystemInput.value.trim() || 'Geral',
      pageCount,
      pageAspects,
      fields,
      pdfData: arrayBuffer,
    };

    await saveTemplate(newTpl);
    closeModal('modal-import-pdf');
    await refreshHome();

    if (fields.length === 0) {
      showToast(
        `PDF importado (${pageCount} pág.), sem campos editáveis. Use "Consertar Campos" no Modo Preparação.`,
        'info'
      );
    } else {
      showToast(`Modelo importado com ${fields.length} campos!`, 'success');
    }
  } catch (err) {
    console.error(err);
    showToast('Erro ao ler o PDF. Verifique se não está protegido por senha.', 'error');
  } finally {
    btnSubmitImport.disabled = false;
    importProgressEl.classList.add('hidden');
  }
});

// --- New Character Modal ---

const newCharNameInput = document.getElementById('new-char-name');
const newCharTplSelect = document.getElementById('new-char-template');
const newCharCampaignInput = document.getElementById('new-char-campaign');
const newCharTagsInput = document.getElementById('new-char-tags');

function openNewCharModal(preselectTplId = null) {
  if (templates.length === 0) {
    openGalleryModal();
    return;
  }
  newCharNameInput.value = '';
  newCharCampaignInput.value = '';
  newCharTagsInput.value = '';
  newCharTplSelect.innerHTML = '';
  for (const tpl of templates) {
    const opt = document.createElement('option');
    opt.value = tpl.id;
    opt.textContent = `${tpl.system} — ${tpl.name}`;
    newCharTplSelect.appendChild(opt);
  }
  if (preselectTplId) newCharTplSelect.value = preselectTplId;
  openModal('modal-new-char');
  setTimeout(() => newCharNameInput.focus(), 50);
}

document.getElementById('btn-new-character').addEventListener('click', () => openNewCharModal());

document.getElementById('form-new-char').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = newCharNameInput.value.trim();
  const templateId = newCharTplSelect.value;
  if (!name || !templateId) return;

  const campaign = newCharCampaignInput.value.trim();
  const tags = newCharTagsInput.value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const char = await saveCharacter({
    id: generateId('char'),
    templateId,
    name,
    campaign,
    tags,
    values: {},
  });

  closeModal('modal-new-char');
  await refreshHome();
  await openCharacter(char.id);
});

// --- Helpers ---

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// --- Boot ---
initPersistentStorage();
const hadShareHash = window.location.hash.startsWith('#share=');
refreshHome().then(async () => {
  await checkIncomingShareHash();
  if (!hadShareHash && characters.length === 0 && !tutorial.hasSeen()) {
    tutorial.open(0);
  }
});
