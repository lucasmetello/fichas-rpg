import { loadPdfDocument, renderPageToCanvas } from './pdf.js';
import { saveTemplate, generateId } from './db.js';

const BASE_PAGE_WIDTH = 900;
const SNAP_STEP = 0.5;
const MAX_HISTORY = 50;

export function createTemplateEditor({ onBack, onToast }) {
  const viewEl = document.getElementById('view-editor');
  const pagesEl = document.getElementById('editor-pages');
  const nameInput = document.getElementById('editor-tpl-name');
  const systemInput = document.getElementById('editor-tpl-system');
  const zoomLabelEl = document.getElementById('editor-zoom-label');
  const btnUndo = document.getElementById('editor-btn-undo');
  const btnRedo = document.getElementById('editor-btn-redo');
  const btnSnap = document.getElementById('editor-btn-snap');

  const inspectorEmpty = document.getElementById('inspector-empty');
  const inspectorForm = document.getElementById('inspector-form');
  const inspectorMultiNote = document.getElementById('inspector-multi-note');
  const inspName = document.getElementById('insp-name');
  const inspType = document.getElementById('insp-type');
  const inspFontSize = document.getElementById('insp-fontsize');
  const inspAlign = document.getElementById('insp-align');
  const inspColor = document.getElementById('insp-color');
  const inspBold = document.getElementById('insp-bold');
  const inspOpaque = document.getElementById('insp-opaque');
  const inspFormula = document.getElementById('insp-formula');
  const inspRollable = document.getElementById('insp-rollable');
  const inspRollFormula = document.getElementById('insp-roll-formula');
  const inspRollFormulaWrap = document.getElementById('insp-roll-formula-wrap');
  const inspX = document.getElementById('insp-x');
  const inspY = document.getElementById('insp-y');
  const inspW = document.getElementById('insp-w');
  const inspH = document.getElementById('insp-h');

  let template = null;
  let returnCharId = null;
  let pdfDoc = null;
  let zoom = 0.9;
  let selectedIds = new Set();
  let activeTool = 'select'; // 'select' | 'text' | 'textarea' | 'checkbox' | 'image'
  let snapEnabled = false;

  // Undo / Redo stacks (armazenam snapshots JSON de template.fields)
  let undoStack = [];
  let redoStack = [];

  function snapshotFields() {
    return JSON.stringify(template ? template.fields : []);
  }

  function pushHistory() {
    if (!template) return;
    const snap = snapshotFields();
    if (undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    if (btnUndo) btnUndo.disabled = undoStack.length <= 1;
    if (btnRedo) btnRedo.disabled = redoStack.length === 0;
  }

  function undo() {
    if (!template || undoStack.length <= 1) return;
    const current = undoStack.pop();
    redoStack.push(current);
    template.fields = JSON.parse(undoStack[undoStack.length - 1]);
    selectedIds.clear();
    rebuildFieldLayers();
    syncInspector();
    updateHistoryButtons();
  }

  function redo() {
    if (!template || redoStack.length === 0) return;
    const next = redoStack.pop();
    undoStack.push(next);
    template.fields = JSON.parse(next);
    selectedIds.clear();
    rebuildFieldLayers();
    syncInspector();
    updateHistoryButtons();
  }

  function getSelectedFields() {
    if (!template || selectedIds.size === 0) return [];
    return template.fields.filter((f) => selectedIds.has(f.id));
  }

  function getPrimarySelectedField() {
    const list = getSelectedFields();
    return list.length > 0 ? list[list.length - 1] : null;
  }

  function snapVal(val) {
    if (!snapEnabled) return round2(val);
    return round2(Math.round(val / SNAP_STEP) * SNAP_STEP);
  }

  function setTool(tool) {
    activeTool = tool;
    document.querySelectorAll('.tool-switcher [data-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    pagesEl.querySelectorAll('.fields-layer').forEach((layer) => {
      layer.classList.toggle('placing-cursor', tool !== 'select');
    });
  }

  function updateSelectionVisuals() {
    pagesEl.querySelectorAll('.editor-field-box').forEach((box) => {
      box.classList.toggle('selected', selectedIds.has(box.dataset.fieldId));
    });
  }

  function selectField(fieldId, additive = false) {
    if (!fieldId) {
      selectedIds.clear();
    } else if (additive) {
      if (selectedIds.has(fieldId)) selectedIds.delete(fieldId);
      else selectedIds.add(fieldId);
    } else {
      selectedIds.clear();
      selectedIds.add(fieldId);
    }
    updateSelectionVisuals();
    syncInspector();
  }

  function syncInspector() {
    const selected = getSelectedFields();
    const field = getPrimarySelectedField();
    if (!field) {
      inspectorEmpty.classList.remove('hidden');
      inspectorForm.classList.add('hidden');
      return;
    }
    inspectorEmpty.classList.add('hidden');
    inspectorForm.classList.remove('hidden');

    if (inspectorMultiNote) {
      if (selected.length > 1) {
        inspectorMultiNote.textContent = `${selected.length} campos selecionados (estilo/fonte/exclusão aplicam em todos)`;
        inspectorMultiNote.classList.remove('hidden');
      } else {
        inspectorMultiNote.classList.add('hidden');
      }
    }

    inspName.value = field.name || '';
    inspType.value = field.type || 'text';
    inspFontSize.value = field.fontSize ?? 13;
    inspAlign.value = field.align || 'left';
    if (inspColor) inspColor.value = field.color || '#111827';
    if (inspBold) inspBold.checked = Boolean(field.bold);
    if (inspOpaque) inspOpaque.checked = Boolean(field.opaque);
    if (inspFormula) inspFormula.value = field.formula || '';
    if (inspRollable) inspRollable.checked = Boolean(field.rollable);
    if (inspRollFormula) inspRollFormula.value = field.rollFormula || '1d20+@self';
    if (inspRollFormulaWrap) inspRollFormulaWrap.classList.toggle('hidden', !field.rollable);
    inspX.value = round2(field.x);
    inspY.value = round2(field.y);
    inspW.value = round2(field.width);
    inspH.value = round2(field.height);
  }

  function updateBoxElement(field) {
    const box = pagesEl.querySelector(`.editor-field-box[data-field-id="${field.id}"]`);
    if (!box) return;
    box.style.left = `${field.x}%`;
    box.style.top = `${field.y}%`;
    box.style.width = `${field.width}%`;
    box.style.height = `${field.height}%`;
    const tag = box.querySelector('.editor-field-tag');
    if (tag) {
      const icons = `${field.formula ? 'ƒ ' : ''}${field.rollable ? '🎲 ' : ''}`;
      tag.textContent = field.type === 'checkbox' ? '☑' : `${icons}${field.name || field.type}`;
    }
  }

  function createFieldBox(field, layer) {
    const box = document.createElement('div');
    box.className = 'editor-field-box';
    box.dataset.fieldId = field.id;
    box.style.left = `${field.x}%`;
    box.style.top = `${field.y}%`;
    box.style.width = `${field.width}%`;
    box.style.height = `${field.height}%`;

    const tag = document.createElement('span');
    tag.className = 'editor-field-tag';
    const icons = `${field.formula ? 'ƒ ' : ''}${field.rollable ? '🎲 ' : ''}`;
    tag.textContent = field.type === 'checkbox' ? '☑' : `${icons}${field.name || field.type}`;
    box.appendChild(tag);

    const handle = document.createElement('div');
    handle.className = 'resize-handle';
    box.appendChild(handle);

    box.addEventListener('pointerdown', (e) => {
      if (activeTool !== 'select') return;
      e.stopPropagation();

      if (e.shiftKey) {
        selectField(field.id, true);
        return;
      }

      if (!selectedIds.has(field.id)) {
        selectField(field.id, false);
      }

      const isResize = e.target === handle;
      const rect = layer.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;

      const movingFields = isResize ? [field] : getSelectedFields().filter((f) => f.page === field.page);
      const origins = new Map(movingFields.map((f) => [f.id, { x: f.x, y: f.y, w: f.width, h: f.height }]));
      let moved = false;

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;
        if (Math.abs(dxPct) > 0.05 || Math.abs(dyPct) > 0.05) moved = true;

        if (isResize) {
          const orig = origins.get(field.id);
          field.width = clamp(snapVal(orig.w + dxPct), 0.8, 100 - field.x);
          field.height = clamp(snapVal(orig.h + dyPct), 0.8, 100 - field.y);
          updateBoxElement(field);
        } else {
          for (const mf of movingFields) {
            const orig = origins.get(mf.id);
            mf.x = clamp(snapVal(orig.x + dxPct), 0, 100 - mf.width);
            mf.y = clamp(snapVal(orig.y + dyPct), 0, 100 - mf.height);
            updateBoxElement(mf);
          }
        }
        syncInspector();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (moved) pushHistory();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    return box;
  }

  function rebuildFieldLayers() {
    if (!template) return;
    pagesEl.querySelectorAll('.fields-layer').forEach((layer) => {
      const pageNum = parseInt(layer.dataset.page, 10);
      layer.innerHTML = '';
      const pageFields = template.fields.filter((f) => f.page === pageNum);
      for (const field of pageFields) {
        layer.appendChild(createFieldBox(field, layer));
      }
    });
    updateSelectionVisuals();
  }

  async function renderAllPages() {
    if (!pdfDoc || !template) return;
    pagesEl.innerHTML = '';
    const pageWidth = Math.round(BASE_PAGE_WIDTH * zoom);
    zoomLabelEl.textContent = `${Math.round(zoom * 100)}%`;

    for (let pageNum = 1; pageNum <= template.pageCount; pageNum++) {
      const aspect = template.pageAspects?.[pageNum - 1] || 0.707;
      const pageHeight = Math.round(pageWidth / aspect);

      const pageWrap = document.createElement('div');
      pageWrap.className = 'sheet-page';
      pageWrap.style.width = `${pageWidth}px`;
      pageWrap.style.height = `${pageHeight}px`;

      const canvas = document.createElement('canvas');
      pageWrap.appendChild(canvas);

      const layer = document.createElement('div');
      layer.className = 'fields-layer';
      layer.dataset.page = String(pageNum);
      if (activeTool !== 'select') layer.classList.add('placing-cursor');
      if (snapEnabled) layer.classList.add('grid-enabled');

      layer.addEventListener('pointerdown', (e) => {
        if (e.target !== layer) return;
        if (activeTool === 'select') {
          selectField(null);
          return;
        }

        const rect = layer.getBoundingClientRect();
        const clickX = ((e.clientX - rect.left) / rect.width) * 100;
        const clickY = ((e.clientY - rect.top) / rect.height) * 100;

        const defaults = {
          text: { w: 16, h: 2.6, fontSize: 13 },
          textarea: { w: 28, h: 10, fontSize: 11 },
          checkbox: { w: 2.2, h: 1.8, fontSize: 13 },
          image: { w: 24, h: 22, fontSize: 12 },
        }[activeTool];

        const newField = {
          id: generateId('f'),
          name: `Novo ${activeTool}`,
          page: pageNum,
          type: activeTool,
          x: clamp(snapVal(clickX - defaults.w / 2), 0, 100 - defaults.w),
          y: clamp(snapVal(clickY - defaults.h / 2), 0, 100 - defaults.h),
          width: defaults.w,
          height: defaults.h,
          fontSize: defaults.fontSize,
          align: 'left',
        };

        template.fields.push(newField);
        const box = createFieldBox(newField, layer);
        layer.appendChild(box);
        setTool('select');
        selectField(newField.id);
        pushHistory();
      });

      const pageFields = template.fields.filter((f) => f.page === pageNum);
      for (const field of pageFields) {
        layer.appendChild(createFieldBox(field, layer));
      }

      pageWrap.appendChild(layer);
      pagesEl.appendChild(pageWrap);
      await renderPageToCanvas(pdfDoc, pageNum, canvas, pageWidth);
    }

    updateSelectionVisuals();
  }

  // --- Inspector bindings ---

  inspName.addEventListener('input', () => {
    const f = getPrimarySelectedField();
    if (!f) return;
    f.name = inspName.value;
    updateBoxElement(f);
  });
  inspName.addEventListener('change', pushHistory);

  inspType.addEventListener('change', () => {
    for (const f of getSelectedFields()) {
      f.type = inspType.value;
      updateBoxElement(f);
    }
    pushHistory();
  });

  inspFontSize.addEventListener('input', () => {
    const val = clamp(parseInt(inspFontSize.value, 10) || 13, 6, 48);
    for (const f of getSelectedFields()) f.fontSize = val;
  });
  inspFontSize.addEventListener('change', pushHistory);

  inspAlign.addEventListener('change', () => {
    for (const f of getSelectedFields()) f.align = inspAlign.value;
    pushHistory();
  });

  if (inspColor) {
    inspColor.addEventListener('change', () => {
      for (const f of getSelectedFields()) f.color = inspColor.value;
      pushHistory();
    });
  }

  if (inspBold) {
    inspBold.addEventListener('change', () => {
      for (const f of getSelectedFields()) f.bold = inspBold.checked;
      pushHistory();
    });
  }

  if (inspOpaque) {
    inspOpaque.addEventListener('change', () => {
      for (const f of getSelectedFields()) f.opaque = inspOpaque.checked;
      pushHistory();
    });
  }

  if (inspFormula) {
    inspFormula.addEventListener('input', () => {
      const f = getPrimarySelectedField();
      if (!f) return;
      const val = inspFormula.value.trim();
      if (val) f.formula = val;
      else delete f.formula;
      updateBoxElement(f);
    });
    inspFormula.addEventListener('change', pushHistory);
  }

  if (inspRollable) {
    inspRollable.addEventListener('change', () => {
      for (const f of getSelectedFields()) {
        f.rollable = inspRollable.checked;
        if (f.rollable && !f.rollFormula) f.rollFormula = '1d20+@self';
        updateBoxElement(f);
      }
      if (inspRollFormulaWrap) inspRollFormulaWrap.classList.toggle('hidden', !inspRollable.checked);
      pushHistory();
    });
  }

  if (inspRollFormula) {
    inspRollFormula.addEventListener('input', () => {
      for (const f of getSelectedFields()) {
        f.rollFormula = inspRollFormula.value.trim() || '1d20+@self';
      }
    });
    inspRollFormula.addEventListener('change', pushHistory);
  }

  [
    [inspX, 'x', 0, 100],
    [inspY, 'y', 0, 100],
    [inspW, 'width', 0.5, 100],
    [inspH, 'height', 0.5, 100],
  ].forEach(([input, key, min, max]) => {
    input.addEventListener('input', () => {
      const f = getPrimarySelectedField();
      if (!f) return;
      const val = parseFloat(input.value);
      if (!Number.isNaN(val)) {
        f[key] = clamp(round2(val), min, max);
        updateBoxElement(f);
      }
    });
    input.addEventListener('change', pushHistory);
  });

  document.getElementById('insp-btn-duplicate').addEventListener('click', () => {
    const selected = getSelectedFields();
    if (!selected.length || !template) return;
    const newIds = [];
    for (const f of selected) {
      const copy = {
        ...f,
        id: generateId('f'),
        name: `${f.name || 'Campo'} (cópia)`,
        x: clamp(round2(f.x + 1.5), 0, 100 - f.width),
        y: clamp(round2(f.y + 1.5), 0, 100 - f.height),
      };
      template.fields.push(copy);
      const layer = pagesEl.querySelector(`.fields-layer[data-page="${copy.page}"]`);
      if (layer) layer.appendChild(createFieldBox(copy, layer));
      newIds.push(copy.id);
    }
    selectedIds = new Set(newIds);
    updateSelectionVisuals();
    syncInspector();
    pushHistory();
  });

  function deleteSelectedFields() {
    if (selectedIds.size === 0 || !template) return;
    template.fields = template.fields.filter((item) => !selectedIds.has(item.id));
    for (const id of selectedIds) {
      const box = pagesEl.querySelector(`.editor-field-box[data-field-id="${id}"]`);
      if (box) box.remove();
    }
    selectField(null);
    pushHistory();
  }

  document.getElementById('insp-btn-delete').addEventListener('click', deleteSelectedFields);

  document.querySelectorAll('.tool-switcher [data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

  if (btnUndo) btnUndo.addEventListener('click', undo);
  if (btnRedo) btnRedo.addEventListener('click', redo);

  if (btnSnap) {
    btnSnap.addEventListener('click', () => {
      snapEnabled = !snapEnabled;
      btnSnap.classList.toggle('active', snapEnabled);
      pagesEl.querySelectorAll('.fields-layer').forEach((layer) => {
        layer.classList.toggle('grid-enabled', snapEnabled);
      });
    });
  }

  document.getElementById('editor-zoom-out').addEventListener('click', () => {
    zoom = Math.max(0.45, Math.round((zoom - 0.15) * 100) / 100);
    renderAllPages();
  });

  document.getElementById('editor-zoom-in').addEventListener('click', () => {
    zoom = Math.min(2.0, Math.round((zoom + 0.15) * 100) / 100);
    renderAllPages();
  });

  document.getElementById('editor-btn-save').addEventListener('click', async () => {
    if (!template) return;
    template.name = nameInput.value.trim() || 'Modelo sem nome';
    template.system = systemInput.value.trim() || 'Geral';
    try {
      await saveTemplate(template);
      onToast('Modelo salvo com sucesso!', 'success');
    } catch (err) {
      console.error(err);
      onToast('Erro ao salvar modelo.', 'error');
    }
  });

  document.getElementById('editor-btn-back').addEventListener('click', async () => {
    const targetCharId = returnCharId;
    await close();
    onBack(targetCharId);
  });

  window.addEventListener('keydown', (e) => {
    if (viewEl.classList.contains('hidden')) return;
    const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

    // Ctrl+Z / Ctrl+Y
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isTyping) {
      e.preventDefault();
      redo();
      return;
    }

    if (isTyping) return;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedIds.size > 0) {
        e.preventDefault();
        deleteSelectedFields();
      }
    } else if (e.key === 'Escape') {
      setTool('select');
      selectField(null);
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectedIds.size > 0) {
      e.preventDefault();
      const step = e.shiftKey ? 1.0 : 0.2;
      const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
      const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
      for (const f of getSelectedFields()) {
        f.x = clamp(round2(f.x + dx), 0, 100 - f.width);
        f.y = clamp(round2(f.y + dy), 0, 100 - f.height);
        updateBoxElement(f);
      }
      syncInspector();
      pushHistory();
    }
  });

  async function open(tpl, backToCharId = null) {
    template = {
      ...tpl,
      fields: tpl.fields.map((f) => ({ ...f })),
    };
    returnCharId = backToCharId;
    selectedIds.clear();
    undoStack = [snapshotFields()];
    redoStack = [];
    updateHistoryButtons();
    setTool('select');
    syncInspector();

    nameInput.value = template.name || '';
    systemInput.value = template.system || '';
    viewEl.classList.remove('hidden');
    pagesEl.innerHTML = '<div class="status-banner">Carregando modelo...</div>';

    try {
      pdfDoc = await loadPdfDocument(template.pdfData);
      await renderAllPages();
    } catch (err) {
      console.error(err);
      pagesEl.innerHTML = '<div class="status-banner">Erro ao carregar PDF.</div>';
      onToast('Erro ao abrir PDF no editor.', 'error');
    }
  }

  async function close() {
    viewEl.classList.add('hidden');
    pagesEl.innerHTML = '';
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch (_) {}
      pdfDoc = null;
    }
    template = null;
    returnCharId = null;
    selectedIds.clear();
    undoStack = [];
    redoStack = [];
  }

  return { open, close };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
