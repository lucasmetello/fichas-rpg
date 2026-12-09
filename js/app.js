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
import { STARTER_CATALOG } from './starterTemplates.js';
import { createShareUrl, parseShareHash, renderQrToCanvas } from './share.js';
import {
  getGistConfig,
  saveGistConfig,
  saveBackupToSyncedFile,
  loadBackupFromSyncedFile,
  pushBackupToGist,
  pullBackupFromGist,
} from './cloudBackup.js';
import { createLiveTable } from './liveTable.js';

const THEME_STORAGE_KEY = 'fichas_rpg_theme';

const viewHome = document.getElementById('view-home');
const panelCharacters = document.getElementById('panel-characters');
const panelTemplates = document.getElementById('panel-templates');
const countCharactersEl = document.getElementById('count-characters');
const countTemplatesEl = document.getElementById('count-templates');
const searchInput = document.getElementById('search-input');
const filterSystemSelect = document.getElementById('filter-system');
const filterCampaignSelect = document.getElementById('filter-campaign');
const toastContainer = document.getElementById('toast-container');
const themeSelect = document.getElementById('select-theme');

let templates = [];
let characters = [];
let activeTab = 'characters';
let selectedPdfFile = null;

function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3800);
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

// --- PWA Install & Service Worker ---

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
      showToast('App instalado com sucesso!', 'success');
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

// --- Live Table P2P ---

const liveStatusDot = document.getElementById('live-status-dot');
const liveSetupPanel = document.getElementById('live-setup-panel');
const liveConnectedPanel = document.getElementById('live-connected-panel');
const liveRoleLabel = document.getElementById('live-role-label');
const liveRoomCodeDisplay = document.getElementById('live-room-code-display');
const liveHostPlayersWrap = document.getElementById('live-host-players-wrap');
const livePlayersList = document.getElementById('live-players-list');
const liveRollsList = document.getElementById('live-rolls-list');

const liveTable = createLiveTable({
  onUpdate: (state) => {
    if (liveStatusDot) liveStatusDot.classList.toggle('online', state.connected);
    liveSetupPanel.classList.toggle('hidden', state.mode !== 'idle');
    liveConnectedPanel.classList.toggle('hidden', state.mode === 'idle');

    if (state.mode !== 'idle') {
      liveRoleLabel.textContent = state.mode === 'host' ? '👑 Mestre (Host)' : '⚔️ Jogador Conectado';
      liveRoomCodeDisplay.textContent = state.roomCode;
      liveHostPlayersWrap.classList.toggle('hidden', state.mode !== 'host');

      if (state.mode === 'host') {
        livePlayersList.innerHTML = '';
        if (state.players.length === 0) {
          livePlayersList.innerHTML = '<div class="muted small">Aguardando jogadores entrarem com o código da sala...</div>';
        } else {
          for (const p of state.players) {
            const hpPct = p.hp?.max > 0 ? Math.max(0, Math.min(100, (p.hp.current / p.hp.max) * 100)) : 0;
            const conds = (p.conditions || []).map((c) => `<span class="tag-pill">${escapeHtml(c)}</span>`).join('');
            const card = document.createElement('div');
            card.className = 'live-player-card';
            card.innerHTML = `
              <div class="card-top">
                <strong>${escapeHtml(p.name)}</strong>
                <span class="pill">${escapeHtml(p.system || 'RPG')}</span>
              </div>
              <div class="small muted">PV: ${p.hp?.current ?? 0}/${p.hp?.max ?? 0} • PM: ${p.mp?.current ?? 0}/${p.mp?.max ?? 0} • SAN: ${p.san?.current ?? 0}/${p.san?.max ?? 0}</div>
              <div class="stat-bar-track"><div class="stat-bar-fill bar-hp" style="width:${hpPct}%"></div></div>
              ${conds ? `<div class="tag-row">${conds}</div>` : ''}
            `;
            livePlayersList.appendChild(card);
          }
        }
      }

      liveRollsList.innerHTML = '';
      if (state.rollFeed.length === 0) {
        liveRollsList.innerHTML = '<div class="muted small">As rolagens da mesa aparecerão aqui em tempo real.</div>';
      } else {
        for (const r of state.rollFeed.slice(0, 15)) {
          const item = document.createElement('div');
          item.className = `roll-history-item${r.isCrit ? ' is-crit' : r.isFumble ? ' is-fumble' : ''}`;
          item.innerHTML = `
            <div>
              <strong>${escapeHtml(r.playerName)}:</strong> ${escapeHtml(r.label)}
              <div class="muted small">${escapeHtml(r.breakdown)}</div>
            </div>
            <span class="roll-history-total">${r.total}</span>
          `;
          liveRollsList.appendChild(item);
        }
      }
    }
  },
  onToast: showToast,
});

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
  onLiveState: (playerState) => {
    liveTable.sendPlayerState(playerState);
  },
  onLiveRoll: (rollRes, playerName) => {
    liveTable.broadcastRoll(rollRes, playerName);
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
  countTemplatesEl.textContent = String(templates.length);
  countCharactersEl.textContent = String(characters.length);
  populateFilters();
  renderLists();
}

function populateFilters() {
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
}

function renderLists() {
  const q = searchInput.value.trim().toLowerCase();
  const sysFilter = filterSystemSelect.value;
  const campFilter = filterCampaignSelect.value;
  const templateMap = new Map(templates.map((t) => [t.id, t]));

  // Characters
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
        <h3>${hasTemplates ? 'Nenhum personagem encontrado' : 'Comece importando uma ficha PDF ou modelo pronto'}</h3>
        <p>${
          hasTemplates
            ? 'Crie um novo personagem usando um dos seus modelos importados.'
            : 'Importe qualquer ficha em PDF editável/estática ou experimente um dos modelos prontos gratuitos.'
        }</p>
        <div class="toolbar-group" style="justify-content:center">
          <button class="btn ${hasTemplates ? 'btn-accent' : 'btn-primary'}" id="empty-cta-btn">
            ${hasTemplates ? '+ Novo Personagem' : '+ Importar PDF'}
          </button>
          ${!hasTemplates ? '<button class="btn btn-secondary" id="empty-gallery-btn">✨ Ver Modelos Prontos</button>' : ''}
        </div>
      </div>
    `;
    document.getElementById('empty-cta-btn').addEventListener('click', () => {
      if (hasTemplates) openNewCharModal();
      else openModal('modal-import-pdf');
    });
    const galBtn = document.getElementById('empty-gallery-btn');
    if (galBtn) galBtn.addEventListener('click', openGalleryModal);
  } else {
    for (const char of filteredChars) {
      const tpl = templateMap.get(char.templateId);
      const portrait = getCharacterPortrait(char, tpl);
      const tagsHtml = [
        char.campaign ? `<span class="tag-pill tag-campaign">📁 ${escapeHtml(char.campaign)}</span>` : '',
        ...(char.tags || []).map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`),
      ]
        .filter(Boolean)
        .join('');

      const card = document.createElement('article');
      card.className = 'card';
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
              <span class="pill">${escapeHtml(tpl?.system || 'Modelo removido')}</span>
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
          <button class="btn btn-primary btn-sm" data-act="open">Abrir Ficha</button>
          <button class="btn btn-secondary btn-sm" data-act="duplicate">Duplicar</button>
          <button class="btn btn-secondary btn-sm" data-act="export">JSON</button>
          <button class="btn btn-danger btn-sm" data-act="delete">Excluir</button>
        </div>
      `;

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
        <p>Importe uma ficha em PDF ou escolha um modelo pronto na galeria.</p>
        <div class="toolbar-group" style="justify-content:center">
          <button class="btn btn-primary" id="empty-tpl-btn">+ Importar PDF</button>
          <button class="btn btn-secondary" id="empty-tpl-gallery-btn">✨ Modelos Prontos</button>
        </div>
      </div>
    `;
    document.getElementById('empty-tpl-btn').addEventListener('click', () => openModal('modal-import-pdf'));
    document.getElementById('empty-tpl-gallery-btn').addEventListener('click', openGalleryModal);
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
filterCampaignSelect.addEventListener('change', renderLists);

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
      <button type="button" class="btn btn-primary btn-sm">Importar Modelo</button>
    `;
    const btn = card.querySelector('button');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Gerando PDF...';
      try {
        const tpl = await item.build();
        await saveTemplate(tpl);
        await refreshHome();
        closeModal('modal-gallery');
        showToast(`Modelo "${tpl.name}" adicionado!`, 'success');
      } catch (err) {
        console.error(err);
        showToast('Erro ao gerar modelo pronto.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Importar Modelo';
      }
    });
    listEl.appendChild(card);
  }
  openModal('modal-gallery');
}

document.getElementById('btn-open-gallery').addEventListener('click', openGalleryModal);

// --- Share Modal (URL + QR) ---

async function openShareModal(char, tpl) {
  const urlInput = document.getElementById('share-url-input');
  const qrCanvas = document.getElementById('share-qr-canvas');
  const warnEl = document.getElementById('share-warning');

  try {
    const { url, strippedImages, length } = await createShareUrl(char, tpl);
    urlInput.value = url;

    const warnings = [];
    if (strippedImages > 0) warnings.push('Imagens/retratos foram omitidos do link para mantê-lo leve.');
    if (length > 2900) warnings.push('Link longo: se o QR Code não ler bem, copie e envie o link direto.');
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
    showToast('Erro ao gerar link de compartilhamento.', 'error');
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
        `Ficha compartilhada "${shared.c.name}" recebida, mas você ainda não tem o modelo "${shared.tName || 'necessário'}". Importe o modelo primeiro.`,
        'error'
      );
      return;
    }

    if (!confirm(`Importar a ficha compartilhada "${shared.c.name}" usando o modelo "${matchedTpl.name}"?`)) {
      return;
    }

    const imported = await saveCharacter({
      id: generateId('char'),
      templateId: matchedTpl.id,
      name: shared.c.name || 'Ficha Compartilhada',
      campaign: shared.c.campaign || '',
      tags: shared.c.tags || [],
      values: shared.c.values || {},
      session: shared.c.session || undefined,
      macros: shared.c.macros || [],
    });

    await refreshHome();
    showToast(`Ficha "${imported.name}" importada via link!`, 'success');
    await openCharacter(imported.id);
  } catch (err) {
    console.error(err);
    showToast('Não foi possível ler a ficha do link compartilhado.', 'error');
  }
}

// --- Cloud Backup Modal ---

const gistTokenInput = document.getElementById('gist-token');
const gistIdInput = document.getElementById('gist-id');
const gistStatusEl = document.getElementById('gist-status');

function setGistStatus(msg, isError = false) {
  gistStatusEl.textContent = msg;
  gistStatusEl.classList.remove('hidden');
  gistStatusEl.style.color = isError ? '#fecaca' : '';
}

document.getElementById('btn-open-cloud-backup').addEventListener('click', () => {
  const cfg = getGistConfig();
  gistTokenInput.value = cfg.token || '';
  gistIdInput.value = cfg.gistId || '';
  gistStatusEl.classList.add('hidden');
  openModal('modal-cloud');
});

document.getElementById('btn-fs-save').addEventListener('click', async () => {
  try {
    const res = await saveBackupToSyncedFile();
    showToast(`Salvo em "${res.filename}" (${res.templates} modelos, ${res.characters} fichas).`, 'success');
  } catch (err) {
    if (err.name !== 'AbortError') showToast(err.message || 'Erro ao salvar arquivo.', 'error');
  }
});

document.getElementById('btn-fs-load').addEventListener('click', async () => {
  try {
    const res = await loadBackupFromSyncedFile();
    await refreshHome();
    showToast(`Carregado: ${res.templatesImported} modelo(s) e ${res.charactersImported} ficha(s).`, 'success');
  } catch (err) {
    if (err.name !== 'AbortError') showToast(err.message || 'Erro ao carregar arquivo.', 'error');
  }
});

document.getElementById('btn-gist-push').addEventListener('click', async () => {
  try {
    setGistStatus('Enviando backup para o GitHub Gist...');
    const res = await pushBackupToGist(gistTokenInput.value, gistIdInput.value);
    gistIdInput.value = res.gistId;
    setGistStatus(`Backup enviado! ID do Gist: ${res.gistId} (${res.templates} modelos, ${res.characters} fichas).`);
    showToast('Backup salvo no GitHub Gist!', 'success');
  } catch (err) {
    setGistStatus(err.message || 'Erro ao enviar para o Gist.', true);
  }
});

document.getElementById('btn-gist-pull').addEventListener('click', async () => {
  try {
    setGistStatus('Baixando backup do GitHub Gist...');
    saveGistConfig({ token: gistTokenInput.value, gistId: gistIdInput.value });
    const res = await pullBackupFromGist(gistTokenInput.value, gistIdInput.value);
    await refreshHome();
    setGistStatus(`Restaurado: ${res.templatesImported} modelo(s) e ${res.charactersImported} ficha(s).`);
    showToast('Backup restaurado do GitHub Gist!', 'success');
  } catch (err) {
    setGistStatus(err.message || 'Erro ao restaurar do Gist.', true);
  }
});

// --- Live Table Modal Events ---

document.getElementById('btn-open-live-table').addEventListener('click', () => openModal('modal-live'));

document.getElementById('btn-live-host').addEventListener('click', async () => {
  const custom = document.getElementById('live-custom-code').value;
  try {
    const code = await liveTable.hostRoom(custom);
    showToast(`Sala criada! Código: ${code}`, 'success');
  } catch (err) {
    showToast(err.message || 'Não foi possível criar a sala.', 'error');
  }
});

document.getElementById('btn-live-join').addEventListener('click', async () => {
  const code = document.getElementById('live-join-code').value;
  try {
    await liveTable.joinRoom(code, sheetView.getActivePlayerState());
    showToast(`Conectado à sala ${code.toUpperCase()}!`, 'success');
  } catch (err) {
    showToast(err.message || 'Não foi possível entrar na sala.', 'error');
  }
});

document.getElementById('btn-live-disconnect').addEventListener('click', () => {
  liveTable.disconnect();
  showToast('Desconectado da mesa.');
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
const newCharCampaignInput = document.getElementById('new-char-campaign');
const newCharTagsInput = document.getElementById('new-char-tags');

function openNewCharModal(preselectTplId = null) {
  if (templates.length === 0) {
    showToast('Importe um PDF ou um modelo pronto antes de criar um personagem.', 'info');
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
refreshHome().then(checkIncomingShareHash);
