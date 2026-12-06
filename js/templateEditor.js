import { loadPdfDocument, renderPageToCanvas } from './pdf.js';
import { saveTemplate, generateId } from './db.js';

const BASE_PAGE_WIDTH = 900;

export function createTemplateEditor({ onBack, onToast }) {
  const viewEl = document.getElementById('view-editor');
  const pagesEl = document.getElementById('editor-pages');
  const nameInput = document.getElementById('editor-tpl-name');
  const systemInput = document.getElementById('editor-tpl-system');
  const zoomLabelEl = document.getElementById('editor-zoom-label');

  const inspectorEmpty = document.getElementById('inspector-empty');
  const inspectorForm = document.getElementById('inspector-form');
  const inspName = document.getElementById('insp-name');
  const inspType = document.getElementById('insp-type');
  const inspFontSize = document.getElementById('insp-fontsize');
  const inspAlign = document.getElementById('insp-align');
  const inspX = document.getElementById('insp-x');
  const inspY = document.getElementById('insp-y');
  const inspW = document.getElementById('insp-w');
  const inspH = document.getElementById('insp-h');

  let template = null;
  let returnCharId = null;
  let pdfDoc = null;
  let zoom = 0.9;
  let selectedFieldId = null;
  let activeTool = 'select'; // 'select' | 'text' | 'textarea' | 'checkbox'

  function getSelectedField() {
    if (!template || !selectedFieldId) return null;
    return template.fields.find((f) => f.id === selectedFieldId) || null;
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

  function selectField(fieldId) {
    selectedFieldId = fieldId;
    pagesEl.querySelectorAll('.editor-field-box').forEach((box) => {
      box.classList.toggle('selected', box.dataset.fieldId === fieldId);
    });
    syncInspector();
  }

  function syncInspector() {
    const field = getSelectedField();
    if (!field) {
      inspectorEmpty.classList.remove('hidden');
      inspectorForm.classList.add('hidden');
      return;
    }
    inspectorEmpty.classList.add('hidden');
    inspectorForm.classList.remove('hidden');

    inspName.value = field.name || '';
    inspType.value = field.type || 'text';
    inspFontSize.value = field.fontSize ?? 13;
    inspAlign.value = field.align || 'left';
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
    if (tag) tag.textContent = field.type === 'checkbox' ? '☑' : field.name || field.type;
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
    tag.textContent = field.type === 'checkbox' ? '☑' : field.name || field.type;
    box.appendChild(tag);

    const handle = document.createElement('div');
    handle.className = 'resize-handle';
    box.appendChild(handle);

    box.addEventListener('pointerdown', (e) => {
      if (activeTool !== 'select') return;
      e.stopPropagation();
      selectField(field.id);

      const isResize = e.target === handle;
      const rect = layer.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = field.x;
      const origY = field.y;
      const origW = field.width;
      const origH = field.height;

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;

        if (isResize) {
          field.width = clamp(round2(origW + dxPct), 0.8, 100 - field.x);
          field.height = clamp(round2(origH + dyPct), 0.8, 100 - field.y);
        } else {
          field.x = clamp(round2(origX + dxPct), 0, 100 - field.width);
          field.y = clamp(round2(origY + dyPct), 0, 100 - field.height);
        }
        updateBoxElement(field);
        syncInspector();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    return box;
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
          x: clamp(round2(clickX - defaults.w / 2), 0, 100 - defaults.w),
          y: clamp(round2(clickY - defaults.h / 2), 0, 100 - defaults.h),
          width: defaults.w,
          height: defaults.h,
          fontSize: defaults.fontSize,
          align: activeTool === 'text' ? 'left' : 'left',
        };

        template.fields.push(newField);
        const box = createFieldBox(newField, layer);
        layer.appendChild(box);
        setTool('select');
        selectField(newField.id);
      });

      const pageFields = template.fields.filter((f) => f.page === pageNum);
      for (const field of pageFields) {
        layer.appendChild(createFieldBox(field, layer));
      }

      pageWrap.appendChild(layer);
      pagesEl.appendChild(pageWrap);
      await renderPageToCanvas(pdfDoc, pageNum, canvas, pageWidth);
    }

    if (selectedFieldId) selectField(selectedFieldId);
  }

  // --- Inspector bindings ---

  inspName.addEventListener('input', () => {
    const f = getSelectedField();
    if (!f) return;
    f.name = inspName.value;
    updateBoxElement(f);
  });

  inspType.addEventListener('change', () => {
    const f = getSelectedField();
    if (!f) return;
    f.type = inspType.value;
    updateBoxElement(f);
  });

  inspFontSize.addEventListener('input', () => {
    const f = getSelectedField();
    if (!f) return;
    f.fontSize = clamp(parseInt(inspFontSize.value, 10) || 13, 6, 48);
  });

  inspAlign.addEventListener('change', () => {
    const f = getSelectedField();
    if (!f) return;
    f.align = inspAlign.value;
  });

  [
    [inspX, 'x', 0, 100],
    [inspY, 'y', 0, 100],
    [inspW, 'width', 0.5, 100],
    [inspH, 'height', 0.5, 100],
  ].forEach(([input, key, min, max]) => {
    input.addEventListener('input', () => {
      const f = getSelectedField();
      if (!f) return;
      const val = parseFloat(input.value);
      if (!Number.isNaN(val)) {
        f[key] = clamp(round2(val), min, max);
        updateBoxElement(f);
      }
    });
  });

  document.getElementById('insp-btn-duplicate').addEventListener('click', () => {
    const f = getSelectedField();
    if (!f || !template) return;
    const copy = {
      ...f,
      id: generateId('f'),
      name: `${f.name || 'Campo'} (cópia)`,
      x: clamp(round2(f.x + 1.5), 0, 100 - f.width),
      y: clamp(round2(f.y + 1.5), 0, 100 - f.height),
    };
    template.fields.push(copy);
    const layer = pagesEl.querySelector(`.fields-layer[data-page="${copy.page}"]`);
    if (layer) {
      layer.appendChild(createFieldBox(copy, layer));
      selectField(copy.id);
    }
  });

  function deleteSelectedField() {
    const f = getSelectedField();
    if (!f || !template) return;
    template.fields = template.fields.filter((item) => item.id !== f.id);
    const box = pagesEl.querySelector(`.editor-field-box[data-field-id="${f.id}"]`);
    if (box) box.remove();
    selectField(null);
  }

  document.getElementById('insp-btn-delete').addEventListener('click', deleteSelectedField);

  document.querySelectorAll('.tool-switcher [data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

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
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedFieldId) {
        e.preventDefault();
        deleteSelectedField();
      }
    } else if (e.key === 'Escape') {
      setTool('select');
      selectField(null);
    }
  });

  async function open(tpl, backToCharId = null) {
    template = {
      ...tpl,
      fields: tpl.fields.map((f) => ({ ...f })),
    };
    returnCharId = backToCharId;
    selectedFieldId = null;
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
    selectedFieldId = null;
  }

  return { open, close };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
