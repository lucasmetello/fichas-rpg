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
  exportCharacterBackup,
  importBackupJson,
  downloadJson,
  generateId,
} from './db.js';
import { extractPdfTemplate } from './pdf.js';
import { createSheetView } from './sheetView.js';
import { createTemplateEditor } from './templateEditor.js';

const viewHome = document.getElementById('view-home');
const panelCharacters = document.getElementById('panel-characters');
const panelTemplates = document.getElementById('panel-templates');
const countCharactersEl = document.getElementById('count-characters');
const countTemplatesEl = document.getElementById('count-templates');
const searchInput = document.getElementById('search-input');
const filterSystemSelect = document.getElementById('filter-system');
const toastContainer = document.getElementById('toast-container');

let templates = [];
let characters = [];
let activeTab = 'characters';
let selectedPdfFile = null;

function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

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
        await sheetView.open(char, tpl);
        return;
      }
    }
    viewHome.classList.remove('hidden');
  },
  onToast: showToast,
});

// --- Home Rendering ---

async function refreshHome() {
  [templates, characters] = await Promise.all([getAllTemplates(), getAllCharacters()]);
  countTemplatesEl.textContent = String(templates.length);
  countCharactersEl.textContent = String(characters.length);
  populateSystemFilter();
  renderLists();
}

function populateSystemFilter() {
  const currentVal = filterSystemSelect.value;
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
  if (systems.includes(currentVal)) filterSystemSelect.value = currentVal;
}

function renderLists() {
  const q = searchInput.value.trim().toLowerCase();
  const sysFilter = filterSystemSelect.value;
  const templateMap = new Map(templates.map((t) => [t.id, t]));

  // Characters
  const filteredChars = characters.filter((c) => {
    const tpl = templateMap.get(c.templateId);
    const sys = tpl?.system || '';
    if (sysFilter && sys !== sysFilter) return false;
    if (!q) return true;
    return (
      (c.name || '').toLowerCase().includes(q) ||
      sys.toLowerCase().includes(q) ||
      (tpl?.name || '').toLowerCase().includes(q)
    );
  });

  panelCharacters.innerHTML = '';
  if (filteredChars.length === 0) {
    const hasTemplates = templates.length > 0;
    panelCharacters.innerHTML = `
      <div class="empty-state">
        <h3>${hasTemplates ? 'Nenhum personagem encontrado' : 'Comece importando uma ficha PDF'}</h3>
        <p>${
          hasTemplates
            ? 'Crie um novo personagem usando um dos seus modelos importados.'
            : 'Importe qualquer ficha de RPG em PDF editável (ou estática) para criar seus personagens.'
        }</p>
        <button class="btn ${hasTemplates ? 'btn-accent' : 'btn-primary'}" id="empty-cta-btn">
          ${hasTemplates ? '+ Novo Personagem' : '+ Importar Primeiro PDF'}
        </button>
      </div>
    `;
    document.getElementById('empty-cta-btn').addEventListener('click', () => {
      if (hasTemplates) openNewCharModal();
      else openModal('modal-import-pdf');
    });
  } else {
    for (const char of filteredChars) {
      const tpl = templateMap.get(char.templateId);
      const card = document.createElement('article');
      card.className = 'card';
      card.innerHTML = `
        <div class="card-top">
          <h3 class="card-title">${escapeHtml(char.name || 'Sem nome')}</h3>
          <span class="pill">${escapeHtml(tpl?.system || 'Modelo removido')}</span>
        </div>
        <div class="card-meta">
          <span>${escapeHtml(tpl?.name || '—')}</span>
          <span>•</span>
          <span>Atualizado ${formatDate(char.updatedAt)}</span>
        </div>
        <div class="card-actions">
          <button class="btn btn-primary btn-sm" data-act="open">Abrir Ficha</button>
          <button class="btn btn-secondary btn-sm" data-act="duplicate">Duplicar</button>
          <button class="btn btn-secondary btn-sm" data-act="export">JSON</button>
          <button class="btn btn-danger btn-sm" data-act="delete">Excluir</button>
        </div>
      `;

      card.querySelector('[data-act="open"]').addEventListener('click', () => openCharacter(char.id));
      card.querySelector('[data-act="duplicate"]').addEventListener('click', async () => {
        const copy = {
          ...char,
          id: generateId('char'),
          name: `${char.name} (cópia)`,
          values: { ...(char.values || {}) },
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await saveCharacter(copy);
        showToast('Personagem duplicado!', 'success');
        await refreshHome();
      });
      card.querySelector('[data-act="export"]').addEventListener('click', async () => {
        const payload = await exportCharacterBackup(char.id);
        const safe = (char.name || 'personagem').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
        downloadJson(payload, `ficha_${safe}.json`);
        showToast('Personagem exportado!', 'success');
      });
      card.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        if (!confirm(`Excluir a ficha "${char.name}"? Essa ação não pode ser desfeita.`)) return;
        await deleteCharacter(char.id);
        showToast('Personagem excluído.');
        await refreshHome();
      });

      panelCharacters.appendChild(card);
    }
  }

  // Templates
  const filteredTpls = templates.filter((t) => {
    if (sysFilter && t.system !== sysFilter) return false;
    if (!q) return true;
    return (t.name || '').toLowerCase().includes(q) || (t.system || '').toLowerCase().includes(q);
  });

  panelTemplates.innerHTML = '';
  if (filteredTpls.length === 0) {
    panelTemplates.innerHTML = `
      <div class="empty-state">
        <h3>Nenhum modelo importado</h3>
        <p>Importe uma ficha em PDF para usá-la como base para quantos personagens quiser.</p>
        <button class="btn btn-primary" id="empty-tpl-btn">+ Importar PDF</button>
      </div>
    `;
    document.getElementById('empty-tpl-btn').addEventListener('click', () => openModal('modal-import-pdf'));
  } else {
    for (const tpl of filteredTpls) {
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
          <button class="btn btn-accent btn-sm" data-act="new-char">+ Personagem</button>
          <button class="btn btn-secondary btn-sm" data-act="edit">Consertar Campos</button>
          <button class="btn btn-danger btn-sm" data-act="delete">Excluir</button>
        </div>
      `;

      card.querySelector('[data-act="new-char"]').addEventListener('click', () => openNewCharModal(tpl.id));
      card.querySelector('[data-act="edit"]').addEventListener('click', async () => {
        const fresh = await getTemplate(tpl.id);
        if (!fresh) return;
        viewHome.classList.add('hidden');
        await templateEditor.open(fresh);
      });
      card.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        const msg =
          charCount > 0
            ? `Excluir o modelo "${tpl.name}"? Atenção: existem ${charCount} ficha(s) vinculadas a ele que não poderão ser abertas sem esse modelo.`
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
  if (!char) return showToast('Personagem não encontrado.', 'error');
  const tpl = await getTemplate(char.templateId);
  if (!tpl) return showToast('O modelo deste personagem foi removido.', 'error');
  viewHome.classList.add('hidden');
  await sheetView.open(char, tpl);
}

// --- Tabs & Filters ---

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    activeTab = tab.dataset.tab;
    document.querySelectorAll('.tab').forEach((t) => {
      const isAct = t.dataset.tab === activeTab;
      t.classList.toggle('active', isAct);
      t.setAttribute('aria-selected', String(isAct));
    });
    panelCharacters.classList.toggle('hidden', activeTab !== 'characters');
    panelTemplates.classList.toggle('hidden', activeTab !== 'templates');
  });
});

searchInput.addEventListener('input', renderLists);
filterSystemSelect.addEventListener('change', renderLists);

// --- Modals ---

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
        `PDF importado (${pageCount} pág.), mas sem campos editáveis. Use "Consertar Campos" para adicionar campos manualmente.`,
        'info'
      );
    } else {
      showToast(`Modelo importado com ${fields.length} campos em ${pageCount} página(s)!`, 'success');
    }
  } catch (err) {
    console.error(err);
    showToast('Erro ao ler o PDF. Verifique se o arquivo não está protegido por senha.', 'error');
  } finally {
    btnSubmitImport.disabled = false;
    importProgressEl.classList.add('hidden');
  }
});

// --- New Character Modal ---

const newCharNameInput = document.getElementById('new-char-name');
const newCharTplSelect = document.getElementById('new-char-template');

function openNewCharModal(preselectTplId = null) {
  if (templates.length === 0) {
    showToast('Importe pelo menos um PDF de modelo antes de criar um personagem.', 'info');
    openModal('modal-import-pdf');
    return;
  }
  newCharNameInput.value = '';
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

  const char = await saveCharacter({
    id: generateId('char'),
    templateId,
    name,
    values: {},
  });

  closeModal('modal-new-char');
  await refreshHome();
  await openCharacter(char.id);
});

// --- Backup Export / Import ---

document.getElementById('btn-export-backup').addEventListener('click', async () => {
  try {
    const backup = await exportFullBackup();
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadJson(backup, `fichas-rpg-backup_${dateStr}.json`);
    showToast(
      `Backup exportado (${backup.templates.length} modelos, ${backup.characters.length} fichas).`,
      'success'
    );
  } catch (err) {
    console.error(err);
    showToast('Erro ao gerar backup.', 'error');
  }
});

const inputImportBackup = document.getElementById('input-import-backup');
document.getElementById('btn-import-backup').addEventListener('click', () => {
  inputImportBackup.value = '';
  inputImportBackup.click();
});

inputImportBackup.addEventListener('change', async () => {
  const file = inputImportBackup.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    const { templatesImported, charactersImported } = await importBackupJson(payload);
    await refreshHome();
    showToast(
      `Importado com sucesso: ${templatesImported} modelo(s) e ${charactersImported} ficha(s).`,
      'success'
    );
  } catch (err) {
    console.error(err);
    showToast(err.message || 'Erro ao importar arquivo de backup.', 'error');
  }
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
refreshHome();
