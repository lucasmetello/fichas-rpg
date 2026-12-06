import { loadPdfDocument, renderPageToCanvas } from './pdf.js';
import { saveCharacter, exportCharacterBackup, downloadJson } from './db.js';

const BASE_PAGE_WIDTH = 900;

export function createSheetView({ onBack, onOpenEditor, onToast }) {
  const viewEl = document.getElementById('view-sheet');
  const pagesEl = document.getElementById('sheet-pages');
  const pageNavEl = document.getElementById('sheet-page-nav');
  const canvasAreaEl = document.getElementById('sheet-canvas-area');
  const nameInput = document.getElementById('sheet-char-name');
  const systemBadge = document.getElementById('sheet-system-badge');
  const saveStatusEl = document.getElementById('sheet-save-status');
  const zoomLabelEl = document.getElementById('sheet-zoom-label');
  const btnHighlight = document.getElementById('sheet-btn-highlight');

  let currentChar = null;
  let currentTemplate = null;
  let pdfDoc = null;
  let zoom = 1.0;
  let saveTimer = null;
  let dirty = false;
  let highlightFields = false;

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
      }

      pagesEl.appendChild(pageWrap);
      await renderPageToCanvas(pdfDoc, pageNum, canvas, pageWidth);
    }
  }

  function createFieldElement(field, scale) {
    const hasSavedVal = currentChar.values && Object.prototype.hasOwnProperty.call(currentChar.values, field.id);
    const val = hasSavedVal ? currentChar.values[field.id] : field.defaultValue;
    const baseFont = field.fontSize || 13;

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
          scheduleSave();
        } catch (err) {
          console.error(err);
          onToast('Não foi possível carregar essa imagem.', 'error');
        }
      });

      renderImageContent();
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
        scheduleSave();
      });
      return btn;
    }

    if (field.type === 'select' && Array.isArray(field.options) && field.options.length > 0) {
      const sel = document.createElement('select');
      sel.className = `pdf-field${field.opaque ? ' pdf-field-opaque' : ''}`;
      sel.title = field.name || '';
      applyRect(sel, field);
      sel.dataset.baseFont = String(baseFont);
      sel.style.fontSize = `${Math.max(8, baseFont * scale)}px`;
      sel.style.textAlign = field.align || 'left';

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
        scheduleSave();
      });
      return sel;
    }

    const input = document.createElement(field.type === 'textarea' ? 'textarea' : 'input');
    if (field.type !== 'textarea') input.type = 'text';
    input.className = `pdf-field${field.opaque ? ' pdf-field-opaque' : ''}`;
    input.title = field.name || '';
    input.value = typeof val === 'string' ? val : '';
    input.spellcheck = false;
    applyRect(input, field);
    input.dataset.baseFont = String(baseFont);
    input.style.fontSize = `${Math.max(8, baseFont * scale)}px`;
    input.style.textAlign = field.align || 'left';

    input.addEventListener('input', () => {
      currentChar.values[field.id] = input.value;
      scheduleSave();
    });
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
  });

  document.getElementById('sheet-btn-back').addEventListener('click', async () => {
    await flushSave();
    await close();
    onBack();
  });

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
    await flushSave();
    const tplId = currentTemplate.id;
    const charId = currentChar.id;
    await close();
    onOpenEditor(tplId, charId);
  });

  document.getElementById('sheet-btn-export').addEventListener('click', async () => {
    if (!currentChar) return;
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

  document.getElementById('sheet-btn-print').addEventListener('click', async () => {
    await flushSave();
    window.print();
  });

  window.addEventListener('beforeunload', () => {
    if (dirty && currentChar) {
      saveCharacter(currentChar);
    }
  });

  async function open(character, template) {
    currentChar = { ...character, values: { ...(character.values || {}) } };
    currentTemplate = template;
    dirty = false;
    zoom = 1.0;

    nameInput.value = currentChar.name || '';
    systemBadge.textContent = template.system || template.name;
    setSaveStatus('saved');
    pagesEl.classList.toggle('highlight-fields', highlightFields);
    btnHighlight.classList.toggle('active', highlightFields);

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
    viewEl.classList.add('hidden');
    pagesEl.innerHTML = '';
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch (_) {}
      pdfDoc = null;
    }
    currentChar = null;
    currentTemplate = null;
  }

  return { open, close };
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
