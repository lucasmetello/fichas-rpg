import { loadPdfDocument, renderPageToCanvas } from './pdf.js';
import { saveCharacter, exportCharacterBackup, downloadJson } from './db.js';
import { buildFieldValueLookup, evaluateFormula } from './formulas.js';
import { buildFieldRollExpression } from './dice.js';
import { exportFilledPdf } from './pdfExport.js';
import { createSessionDrawer, ensureSessionDefaults } from './sessionDrawer.js';

const BASE_PAGE_WIDTH = 900;
const MAX_HISTORY = 50;

export function createSheetView({ onBack, onOpenEditor, onShare, onToast }) {
  const viewEl = document.getElementById('view-sheet');
  const pagesEl = document.getElementById('sheet-pages');
  const pageNavEl = document.getElementById('sheet-page-nav');
  const canvasAreaEl = document.getElementById('sheet-canvas-area');
  const nameInput = document.getElementById('sheet-char-name');
  const systemBadge = document.getElementById('sheet-system-badge');
  const saveStatusEl = document.getElementById('sheet-save-status');
  const zoomLabelEl = document.getElementById('sheet-zoom-label');
  const btnHighlight = document.getElementById('sheet-btn-highlight');
  const btnUndo = document.getElementById('sheet-btn-undo');
  const btnRedo = document.getElementById('sheet-btn-redo');
  const btnDrawer = document.getElementById('sheet-btn-drawer');
  const btnFabDice = document.getElementById('sheet-fab-dice');
  const btnSheetMore = document.getElementById('sheet-btn-more');
  const modalSheetMore = document.getElementById('modal-sheet-more');
  const btnExportPdf = document.getElementById('sheet-btn-export-pdf');
  const btnShare = document.getElementById('sheet-btn-share');

  function closeMoreModal() {
    if (modalSheetMore) modalSheetMore.classList.add('hidden');
  }

  let currentChar = null;
  let currentTemplate = null;
  let pdfDoc = null;
  let zoom = 1.0;
  let saveTimer = null;
  let dirty = false;
  let highlightFields = false;
  const fieldInputMap = new Map(); // fieldId -> DOM element

  // Undo / Redo for character values
  let undoStack = [];
  let redoStack = [];
  let historyDebounce = null;

  const sessionDrawer = createSessionDrawer({
    onChange: () => {
      scheduleSave();
    },
    onRestoreSnapshot: (snap) => {
      if (!currentChar) return;
      currentChar.values = JSON.parse(JSON.stringify(snap.values || {}));
      currentChar.session = JSON.parse(JSON.stringify(snap.session || currentChar.session));
      syncAllDomFromValues();
      sessionDrawer.bindCharacter(currentChar);
      pushValueHistory(true);
      scheduleSave();
      onToast(`Ficha restaurada para "${snap.name}"!`, 'success');
    },
    onToast,
  });

  function broadcastPlayerState() {
    // Reservado para futuras extensões opcionais
  }

  function pushValueHistory(immediate = false) {
    if (!currentChar) return;
    const commit = () => {
      const snap = JSON.stringify(currentChar.values || {});
      if (undoStack[undoStack.length - 1] === snap) return;
      undoStack.push(snap);
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
      updateUndoButtons();
    };
    clearTimeout(historyDebounce);
    if (immediate) commit();
    else historyDebounce = setTimeout(commit, 400);
  }

  function updateUndoButtons() {
    if (btnUndo) btnUndo.disabled = undoStack.length <= 1;
    if (btnRedo) btnRedo.disabled = redoStack.length === 0;
  }

  function undoValues() {
    if (!currentChar || undoStack.length <= 1) return;
    clearTimeout(historyDebounce);
    const cur = undoStack.pop();
    redoStack.push(cur);
    currentChar.values = JSON.parse(undoStack[undoStack.length - 1]);
    syncAllDomFromValues();
    scheduleSave();
    updateUndoButtons();
  }

  function redoValues() {
    if (!currentChar || redoStack.length === 0) return;
    clearTimeout(historyDebounce);
    const next = redoStack.pop();
    undoStack.push(next);
    currentChar.values = JSON.parse(next);
    syncAllDomFromValues();
    scheduleSave();
    updateUndoButtons();
  }

  function recomputeFormulas() {
    if (!currentTemplate || !currentChar) return;
    const formulaFields = currentTemplate.fields.filter((f) => f.formula);
    if (formulaFields.length === 0) return;

    // 2 passagens para suportar fórmulas que dependem de outras fórmulas
    for (let pass = 0; pass < 2; pass++) {
      const lookup = buildFieldValueLookup(currentTemplate.fields, currentChar.values);
      for (const f of formulaFields) {
        const computed = evaluateFormula(f.formula, lookup);
        currentChar.values[f.id] = computed;
        const el = fieldInputMap.get(f.id);
        if (el && 'value' in el && el.value !== computed) {
          el.value = computed;
        }
      }
    }
  }

  function syncAllDomFromValues() {
    if (!currentTemplate || !currentChar) return;
    for (const f of currentTemplate.fields) {
      const el = fieldInputMap.get(f.id);
      if (!el) continue;
      const hasVal = Object.prototype.hasOwnProperty.call(currentChar.values, f.id);
      const val = hasVal ? currentChar.values[f.id] : f.defaultValue;
      if (f.type === 'checkbox') {
        el.setAttribute('aria-checked', val ? 'true' : 'false');
      } else if (f.type !== 'image' && 'value' in el) {
        el.value = typeof val === 'string' ? val : '';
      }
    }
    recomputeFormulas();
  }

  function setSaveStatus(state) {
    if (state === 'saving') {
      saveStatusEl.textContent = 'Salvando...';
      saveStatusEl.classList.add('saving');
    } else if (state === 'saved') {
      saveStatusEl.textContent = 'Salvo';
      saveStatusEl.classList.remove('saving');
    } else if (state === 'error') {
      saveStatusEl.textContent = 'Erro ao salvar';
      saveStatusEl.classList.add('saving');
    }
  }

  async function flushSave() {
    if (!currentChar || !dirty) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      setSaveStatus('saving');
      currentChar = await saveCharacter(currentChar);
      dirty = false;
      setSaveStatus('saved');
    } catch (err) {
      console.error(err);
      setSaveStatus('error');
      onToast('Erro ao salvar ficha no navegador.', 'error');
    }
  }

  function scheduleSave() {
    dirty = true;
    setSaveStatus('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      flushSave();
    }, 350);
  }

  function updateFieldSizes() {
    const pageWidth = Math.round(BASE_PAGE_WIDTH * zoom);
    const scale = pageWidth / BASE_PAGE_WIDTH;
    const pageEls = pagesEl.querySelectorAll('.sheet-page');
    pageEls.forEach((pageEl) => {
      const aspect = parseFloat(pageEl.dataset.aspect) || 0.707;
      pageEl.style.width = `${pageWidth}px`;
      pageEl.style.height = `${Math.round(pageWidth / aspect)}px`;
    });

    pagesEl.querySelectorAll('[data-base-font]').forEach((el) => {
      const baseFont = parseFloat(el.dataset.baseFont) || 13;
      el.style.fontSize = `${Math.max(8, baseFont * scale)}px`;
    });

    zoomLabelEl.textContent = `${Math.round(zoom * 100)}%`;
  }

  function renderPageNav() {
    if (!currentTemplate || currentTemplate.pageCount <= 1) {
      pageNavEl.classList.add('hidden');
      pageNavEl.innerHTML = '';
      return;
    }
    pageNavEl.classList.remove('hidden');
    pageNavEl.innerHTML = '<span class="page-nav-label">Ir para página:</span>';
    for (let p = 1; p <= currentTemplate.pageCount; p++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'page-nav-btn';
      btn.textContent = String(p);
      btn.addEventListener('click', () => {
        const target = pagesEl.querySelector(`.sheet-page[data-page="${p}"]`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      pageNavEl.appendChild(btn);
    }
  }

  async function renderAllPages() {
    if (!pdfDoc || !currentTemplate || !currentChar) return;
    pagesEl.innerHTML = '';
    fieldInputMap.clear();
    renderPageNav();
    const pageWidth = Math.round(BASE_PAGE_WIDTH * zoom);
    const scale = pageWidth / BASE_PAGE_WIDTH;

    for (let pageNum = 1; pageNum <= currentTemplate.pageCount; pageNum++) {
      const aspect = currentTemplate.pageAspects?.[pageNum - 1] || 0.707;
      const pageHeight = Math.round(pageWidth / aspect);

      const pageWrap = document.createElement('div');
      pageWrap.className = 'sheet-page';
      pageWrap.dataset.page = String(pageNum);
      pageWrap.dataset.aspect = String(aspect);
      pageWrap.style.width = `${pageWidth}px`;
      pageWrap.style.height = `${pageHeight}px`;

      const canvas = document.createElement('canvas');
      pageWrap.appendChild(canvas);

      const layer = document.createElement('div');
      layer.className = 'fields-layer';
      pageWrap.appendChild(layer);

      const pageFields = currentTemplate.fields.filter((f) => f.page === pageNum);
      for (const field of pageFields) {
        const el = createFieldElement(field, scale);
        layer.appendChild(el);
        if (field.rollable && field.type !== 'image' && field.type !== 'checkbox') {
          layer.appendChild(createRollBadge(field));
        }
      }

      pagesEl.appendChild(pageWrap);
      await renderPageToCanvas(pdfDoc, pageNum, canvas, pageWidth);
    }

    recomputeFormulas();
  }

  function createRollBadge(field) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'field-roll-badge no-print';
    btn.textContent = '🎲';
    btn.title = `Rolar ${field.name || 'teste'} (${field.rollFormula || '1d20+@self'})`;
    btn.style.left = `calc(${field.x + field.width}% - 10px)`;
    btn.style.top = `calc(${field.y}% - 8px)`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rawVal = currentChar.values?.[field.id] ?? field.defaultValue ?? '0';
      const expr = buildFieldRollExpression(field, rawVal);
      sessionDrawer.rollFromField(expr, field.name || 'Teste');
    });
    return btn;
  }

  function applyFieldStyle(el, field, scale) {
    const baseFont = field.fontSize || 13;
    el.dataset.baseFont = String(baseFont);
    el.style.fontSize = `${Math.max(8, baseFont * scale)}px`;
    el.style.textAlign = field.align || 'left';
    if (field.color) el.style.color = field.color;
    if (field.bold) el.style.fontWeight = '700';
  }

  function createFieldElement(field, scale) {
    const hasSavedVal = currentChar.values && Object.prototype.hasOwnProperty.call(currentChar.values, field.id);
    const val = hasSavedVal ? currentChar.values[field.id] : field.defaultValue;

    if (field.type === 'image') {
      const box = document.createElement('div');
      box.className = 'pdf-image-field';
      box.title = field.name || 'Clique para adicionar imagem';
      applyRect(box, field);

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.hidden = true;

      const renderImageContent = () => {
        const src = typeof currentChar.values?.[field.id] === 'string' ? currentChar.values[field.id] : '';
        box.innerHTML = '';
        box.appendChild(fileInput);
        if (src) {
          box.classList.add('has-image');
          const img = document.createElement('img');
          img.src = src;
          img.alt = field.name || 'Imagem';
          box.appendChild(img);

          const clearBtn = document.createElement('button');
          clearBtn.type = 'button';
          clearBtn.className = 'pdf-image-clear no-print';
          clearBtn.textContent = '✕';
          clearBtn.title = 'Remover imagem';
          clearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            currentChar.values[field.id] = '';
            renderImageContent();
            pushValueHistory(true);
            scheduleSave();
          });
          box.appendChild(clearBtn);
        } else {
          box.classList.remove('has-image');
          const hint = document.createElement('span');
          hint.className = 'no-print';
          hint.textContent = '+ Imagem';
          box.appendChild(hint);
        }
      };

      box.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const dataUrl = await compressImageToDataUrl(file, 700);
          currentChar.values[field.id] = dataUrl;
          renderImageContent();
          pushValueHistory(true);
          scheduleSave();
        } catch (err) {
          console.error(err);
          onToast('Não foi possível carregar essa imagem.', 'error');
        }
      });

      renderImageContent();
      fieldInputMap.set(field.id, box);
      return box;
    }

    if (field.type === 'checkbox') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pdf-checkbox';
      btn.setAttribute('role', 'checkbox');
      btn.setAttribute('aria-label', field.name || 'Marcar');
      btn.setAttribute('aria-checked', val ? 'true' : 'false');
      btn.title = field.name || '';
      applyRect(btn, field);

      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-checked') !== 'true';
        btn.setAttribute('aria-checked', next ? 'true' : 'false');
        currentChar.values[field.id] = next;
        recomputeFormulas();
        pushValueHistory(true);
        scheduleSave();
      });
      fieldInputMap.set(field.id, btn);
      return btn;
    }

    if (field.type === 'select' && Array.isArray(field.options) && field.options.length > 0) {
      const sel = document.createElement('select');
      sel.className = `pdf-field${field.opaque ? ' pdf-field-opaque' : ''}`;
      sel.title = field.name || '';
      applyRect(sel, field);
      applyFieldStyle(sel, field, scale);

      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '';
      sel.appendChild(emptyOpt);

      for (const optLabel of field.options) {
        const opt = document.createElement('option');
        opt.value = optLabel;
        opt.textContent = optLabel;
        sel.appendChild(opt);
      }
      sel.value = typeof val === 'string' ? val : '';
      sel.addEventListener('change', () => {
        currentChar.values[field.id] = sel.value;
        recomputeFormulas();
        pushValueHistory(true);
        scheduleSave();
      });
      fieldInputMap.set(field.id, sel);
      return sel;
    }

    const input = document.createElement(field.type === 'textarea' ? 'textarea' : 'input');
    if (field.type !== 'textarea') input.type = 'text';
    const isCalc = Boolean(field.formula);
    input.className = `pdf-field${field.opaque ? ' pdf-field-opaque' : ''}${isCalc ? ' pdf-field-formula' : ''}`;
    input.title = isCalc ? `${field.name || ''} (Fórmula: ${field.formula})` : field.name || '';
    input.value = typeof val === 'string' ? val : '';
    input.spellcheck = false;
    if (isCalc) input.readOnly = true;
    applyRect(input, field);
    applyFieldStyle(input, field, scale);

    if (!isCalc) {
      input.addEventListener('input', () => {
        currentChar.values[field.id] = input.value;
        recomputeFormulas();
        pushValueHistory(false);
        scheduleSave();
      });
    }
    fieldInputMap.set(field.id, input);
    return input;
  }

  function applyRect(el, field) {
    el.style.left = `${field.x}%`;
    el.style.top = `${field.y}%`;
    el.style.width = `${field.width}%`;
    el.style.height = `${field.height}%`;
  }

  async function reRenderCanvasesOnly() {
    if (!pdfDoc || !currentTemplate) return;
    const pageWidth = Math.round(BASE_PAGE_WIDTH * zoom);
    updateFieldSizes();
    const canvases = pagesEl.querySelectorAll('.sheet-page canvas');
    for (let i = 0; i < canvases.length; i++) {
      await renderPageToCanvas(pdfDoc, i + 1, canvases[i], pageWidth);
    }
  }

  function setZoom(nextZoom) {
    zoom = Math.max(0.45, Math.min(2.2, Math.round(nextZoom * 100) / 100));
    reRenderCanvasesOnly();
  }

  // --- Events ---

  nameInput.addEventListener('input', () => {
    if (!currentChar) return;
    currentChar.name = nameInput.value.trim() || 'Sem nome';
    scheduleSave();
    broadcastPlayerState();
  });

  document.getElementById('sheet-btn-back').addEventListener('click', async () => {
    await flushSave();
    await close();
    onBack();
  });

  if (btnUndo) btnUndo.addEventListener('click', undoValues);
  if (btnRedo) btnRedo.addEventListener('click', redoValues);

  const toggleDrawer = () => {
    const openState = sessionDrawer.toggle();
    if (btnDrawer) btnDrawer.classList.toggle('active', openState);
  };

  if (btnDrawer) btnDrawer.addEventListener('click', toggleDrawer);
  if (btnFabDice) btnFabDice.addEventListener('click', toggleDrawer);
  if (btnSheetMore && modalSheetMore) {
    btnSheetMore.addEventListener('click', () => modalSheetMore.classList.remove('hidden'));
  }

  document.getElementById('sheet-zoom-out').addEventListener('click', () => setZoom(zoom - 0.15));
  document.getElementById('sheet-zoom-in').addEventListener('click', () => setZoom(zoom + 0.15));
  document.getElementById('sheet-zoom-fit').addEventListener('click', () => {
    const avail = Math.max(320, canvasAreaEl.clientWidth - 64);
    setZoom(avail / BASE_PAGE_WIDTH);
  });

  btnHighlight.addEventListener('click', () => {
    highlightFields = !highlightFields;
    pagesEl.classList.toggle('highlight-fields', highlightFields);
    btnHighlight.classList.toggle('active', highlightFields);
  });

  document.getElementById('sheet-btn-edit-template').addEventListener('click', async () => {
    if (!currentTemplate || !currentChar) return;
    closeMoreModal();
    await flushSave();
    const tplId = currentTemplate.id;
    const charId = currentChar.id;
    await close();
    onOpenEditor(tplId, charId);
  });

  if (btnShare) {
    btnShare.addEventListener('click', async () => {
      if (!currentChar || !currentTemplate) return;
      closeMoreModal();
      await flushSave();
      if (onShare) onShare(currentChar, currentTemplate);
    });
  }

  document.getElementById('sheet-btn-export').addEventListener('click', async () => {
    if (!currentChar) return;
    closeMoreModal();
    await flushSave();
    try {
      const backup = await exportCharacterBackup(currentChar.id);
      const safeName = (currentChar.name || 'personagem').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
      downloadJson(backup, `ficha_${safeName}.json`);
      onToast('Ficha exportada em .json!', 'success');
    } catch (err) {
      onToast(err.message || 'Erro ao exportar ficha.', 'error');
    }
  });

  if (btnExportPdf) {
    btnExportPdf.addEventListener('click', async () => {
      if (!currentChar || !currentTemplate) return;
      closeMoreModal();
      await flushSave();
      btnExportPdf.disabled = true;
      const oldText = btnExportPdf.textContent;
      btnExportPdf.textContent = 'Gerando PDF...';
      try {
        await exportFilledPdf(currentTemplate, currentChar);
        onToast('PDF preenchido baixado com sucesso!', 'success');
      } catch (err) {
        console.error(err);
        onToast('Erro ao gerar PDF preenchido.', 'error');
      } finally {
        btnExportPdf.disabled = false;
        btnExportPdf.textContent = oldText;
      }
    });
  }

  document.getElementById('sheet-btn-print').addEventListener('click', async () => {
    await flushSave();
    window.print();
  });

  window.addEventListener('keydown', (e) => {
    if (viewEl.classList.contains('hidden')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      e.preventDefault();
      if (e.shiftKey) redoValues();
      else undoValues();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      e.preventDefault();
      redoValues();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (dirty && currentChar) {
      saveCharacter(currentChar);
    }
  });

  async function open(character, template) {
    currentChar = ensureSessionDefaults({
      ...character,
      values: { ...(character.values || {}) },
    });
    currentTemplate = template;
    dirty = false;
    zoom = 1.0;

    undoStack = [JSON.stringify(currentChar.values)];
    redoStack = [];
    updateUndoButtons();

    nameInput.value = currentChar.name || '';
    systemBadge.textContent = template.system || template.name;
    setSaveStatus('saved');
    pagesEl.classList.toggle('highlight-fields', highlightFields);
    btnHighlight.classList.toggle('active', highlightFields);

    sessionDrawer.bindCharacter(currentChar);
    broadcastPlayerState();

    viewEl.classList.remove('hidden');
    pagesEl.innerHTML = '<div class="status-banner">Carregando páginas da ficha...</div>';

    try {
      pdfDoc = await loadPdfDocument(template.pdfData);
      const avail = Math.max(320, canvasAreaEl.clientWidth - 64);
      if (avail < BASE_PAGE_WIDTH) {
        zoom = Math.max(0.5, Math.round((avail / BASE_PAGE_WIDTH) * 100) / 100);
      }
      zoomLabelEl.textContent = `${Math.round(zoom * 100)}%`;
      await renderAllPages();
    } catch (err) {
      console.error(err);
      pagesEl.innerHTML = '<div class="status-banner">Não foi possível carregar o PDF deste modelo.</div>';
      onToast('Erro ao renderizar o PDF.', 'error');
    }
  }

  async function close() {
    clearTimeout(saveTimer);
    clearTimeout(historyDebounce);
    viewEl.classList.add('hidden');
    pagesEl.innerHTML = '';
    fieldInputMap.clear();
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch (_) {}
      pdfDoc = null;
    }
    currentChar = null;
    currentTemplate = null;
  }

  function getActivePlayerState() {
    if (!currentChar) return null;
    return {
      name: currentChar.name || 'Sem nome',
      system: currentTemplate?.system || '',
      hp: currentChar.session?.hp || { current: 0, max: 0 },
      mp: currentChar.session?.mp || { current: 0, max: 0 },
      san: currentChar.session?.san || { current: 0, max: 0 },
      conditions: currentChar.session?.conditions || [],
    };
  }

  return { open, close, getActivePlayerState };
}

function compressImageToDataUrl(file, maxSize = 700) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida.'));
      img.onload = () => {
        const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
