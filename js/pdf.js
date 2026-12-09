const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build';

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import(`${PDFJS_CDN}/pdf.min.mjs`).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN}/pdf.worker.min.mjs`;
      return lib;
    });
  }
  return pdfjsLibPromise;
}

/**
 * Abre um PDF a partir de um ArrayBuffer (clona o buffer para não destacá-lo no Worker).
 */
export async function loadPdfDocument(arrayBuffer) {
  const pdfjsLib = await getPdfJs();
  const dataCopy = new Uint8Array(arrayBuffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({
    data: dataCopy,
    cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/standard_fonts/',
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

/**
 * Extrai metadados das páginas e todos os campos editáveis (AcroForms) em coordenadas %.
 */
export async function extractPdfTemplate(arrayBuffer) {
  const pdfDoc = await loadPdfDocument(arrayBuffer);
  const pageCount = pdfDoc.numPages;
  const pageAspects = [];
  const fields = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    pageAspects.push(viewport.width / viewport.height);

    const annotations = await page.getAnnotations({ intent: 'display' });
    let fieldIndex = 0;

    for (const annot of annotations) {
      if (annot.subtype !== 'Widget' || !annot.rect) continue;
      if (annot.fieldType === 'Btn' && annot.pushButton) continue;

      const rect = viewport.convertToViewportRectangle(annot.rect);
      const leftPx = Math.min(rect[0], rect[2]);
      const topPx = Math.min(rect[1], rect[3]);
      const widthPx = Math.abs(rect[2] - rect[0]);
      const heightPx = Math.abs(rect[3] - rect[1]);

      if (widthPx < 2 || heightPx < 2) continue;

      const x = roundPct((leftPx / viewport.width) * 100);
      const y = roundPct((topPx / viewport.height) * 100);
      const width = roundPct((widthPx / viewport.width) * 100);
      const height = roundPct((heightPx / viewport.height) * 100);

      let type = 'text';
      let options = undefined;

      if (annot.fieldType === 'Btn') {
        type = 'checkbox';
      } else if (annot.fieldType === 'Ch' && Array.isArray(annot.options) && annot.options.length > 0) {
        type = 'select';
        options = annot.options
          .map((opt) => (typeof opt === 'string' ? opt : opt.displayValue || opt.exportValue || ''))
          .filter(Boolean);
      } else {
        // Campo de texto: respeita multiLine do PDF ou caixas grandes de anotações
        const isLargeNotesBox = height > 5.5 && width > 14;
        type = annot.multiLine || isLargeNotesBox ? 'textarea' : 'text';
      }

      const alignMap = { 0: 'left', 1: 'center', 2: 'right' };
      const isCompactBox = type === 'text' && width < 10;
      const align = alignMap[annot.textAlignment] || (isCompactBox ? 'center' : 'left');

      // Estima tamanho de fonte base (relativo a uma página de 900px de largura)
      const refHeightPx = (height / 100) * (900 / (viewport.width / viewport.height));
      let fontSize = 13;
      if (type === 'textarea') {
        fontSize = 11;
      } else if (type === 'text' || type === 'select') {
        fontSize = Math.max(8, Math.min(26, Math.round(refHeightPx * 0.62)));
      }

      const rawVal = typeof annot.fieldValue === 'string' ? annot.fieldValue.trim() : '';
      const hasPrefilledText = (type === 'text' || type === 'textarea' || type === 'select') && rawVal.length > 0;

      fields.push({
        id: `f_p${pageNum}_${fieldIndex++}`,
        name: annot.fieldName || `Campo ${pageNum}.${fieldIndex}`,
        page: pageNum,
        type,
        x,
        y,
        width,
        height,
        fontSize,
        align,
        ...(options ? { options } : {}),
        ...(hasPrefilledText ? { defaultValue: annot.fieldValue, opaque: true } : {}),
      });
    }
  }

  await pdfDoc.destroy();
  return { pageCount, pageAspects, fields };
}

const activeRenderTasks = new WeakMap();

/**
 * Renderiza uma página do PDF no canvas com nitidez HiDPI (cancela render anterior se houver).
 */
export async function renderPageToCanvas(pdfDoc, pageNum, canvas, displayWidth) {
  const prevTask = activeRenderTasks.get(canvas);
  if (prevTask) {
    try {
      prevTask.cancel();
    } catch (_) {}
  }

  const page = await pdfDoc.getPage(pageNum);
  const baseViewport = page.getViewport({ scale: 1.0 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const renderScale = (displayWidth / baseViewport.width) * dpr;
  const viewport = page.getViewport({ scale: renderScale });

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${displayWidth}px`;
  canvas.style.height = `${Math.floor((displayWidth / baseViewport.width) * baseViewport.height)}px`;

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const pdfjsLib = await getPdfJs();
  const renderTask = page.render({
    canvasContext: ctx,
    viewport,
    annotationMode: pdfjsLib.AnnotationMode.ENABLE,
  });
  activeRenderTasks.set(canvas, renderTask);

  try {
    await renderTask.promise;
  } catch (err) {
    if (err?.name !== 'RenderingCancelledException') throw err;
  } finally {
    if (activeRenderTasks.get(canvas) === renderTask) {
      activeRenderTasks.delete(canvas);
    }
  }
}

function roundPct(val) {
  return Math.round(Math.max(0, Math.min(100, val)) * 1000) / 1000;
}
