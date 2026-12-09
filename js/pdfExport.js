/**
 * Exportação real de PDF preenchido (100% offline com pdf-lib em ./vendor/pdf-lib.min.js).
 */

const PDFLIB_LOCAL = new URL('../vendor/pdf-lib.min.js', import.meta.url).href;

let pdfLibPromise = null;

export async function getPdfLib() {
  if (window.PDFLib) return window.PDFLib;
  if (!pdfLibPromise) {
    pdfLibPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PDFLIB_LOCAL;
      script.async = true;
      script.onload = () => (window.PDFLib ? resolve(window.PDFLib) : reject(new Error('pdf-lib não carregou.')));
      script.onerror = () => reject(new Error('Falha ao carregar vendor/pdf-lib.min.js.'));
      document.head.appendChild(script);
    });
  }
  return pdfLibPromise;
}

function hexToRgbValues(hex) {
  const clean = String(hex || '#111827').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const int = parseInt(full, 16);
  if (Number.isNaN(int)) return { r: 0.07, g: 0.09, b: 0.15 };
  return {
    r: ((int >> 16) & 255) / 255,
    g: ((int >> 8) & 255) / 255,
    b: (int & 255) / 255,
  };
}

function sanitizePdfText(str) {
  // Helvetica WinAnsi suporta Latin-1; remove caracteres fora de faixa para não lançar erro
  return String(str || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

function wrapTextLines(text, font, fontSize, maxWidth) {
  const paragraphs = sanitizePdfText(text).split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(test, fontSize) <= maxWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function exportFilledPdf(template, character) {
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const pdfDoc = await PDFDocument.load(template.pdfData.slice(0), { ignoreEncryption: true });
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Tenta achatar campos originais vazios se houver form, mas desenha nossos valores por cima
  try {
    const form = pdfDoc.getForm();
    if (form && form.getFields().length > 0) {
      form.flatten();
    }
  } catch {
    // Alguns PDFs não possuem AcroForm ou não suportam flatten; seguimos normalmente
  }

  const pages = pdfDoc.getPages();
  const values = character.values || {};

  for (const field of template.fields) {
    const page = pages[(field.page || 1) - 1];
    if (!page) continue;

    const { width: pageW, height: pageH } = page.getSize();
    const x = (field.x / 100) * pageW;
    const w = (field.width / 100) * pageW;
    const h = (field.height / 100) * pageH;
    // Coordenada Y no PDF cresce de baixo para cima
    const yTop = pageH - (field.y / 100) * pageH;
    const yBottom = yTop - h;

    const hasSaved = Object.prototype.hasOwnProperty.call(values, field.id);
    const val = hasSaved ? values[field.id] : field.defaultValue;

    if (field.opaque) {
      page.drawRectangle({
        x,
        y: yBottom,
        width: w,
        height: h,
        color: rgb(1, 1, 1),
      });
    }

    if (field.type === 'image') {
      if (typeof val === 'string' && val.startsWith('data:image/')) {
        try {
          const isPng = val.startsWith('data:image/png');
          const base64 = val.split(',')[1];
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
          const scale = Math.min(w / img.width, h / img.height);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          page.drawImage(img, {
            x: x + (w - drawW) / 2,
            y: yBottom + (h - drawH) / 2,
            width: drawW,
            height: drawH,
          });
        } catch (err) {
          console.warn('Falha ao incorporar imagem no PDF:', err);
        }
      }
      continue;
    }

    if (field.type === 'checkbox') {
      if (val) {
        const c = hexToRgbValues(field.color || '#111827');
        const pad = Math.min(w, h) * 0.2;
        page.drawLine({
          start: { x: x + pad, y: yBottom + pad },
          end: { x: x + w - pad, y: yTop - pad },
          thickness: Math.max(1.2, Math.min(w, h) * 0.14),
          color: rgb(c.r, c.g, c.b),
        });
        page.drawLine({
          start: { x: x + w - pad, y: yBottom + pad },
          end: { x: x + pad, y: yTop - pad },
          thickness: Math.max(1.2, Math.min(w, h) * 0.14),
          color: rgb(c.r, c.g, c.b),
        });
      }
      continue;
    }

    const text = sanitizePdfText(val);
    if (!text) continue;

    const font = field.bold ? fontBold : fontRegular;
    // Converte fontSize de referência (900px) para pontos do PDF
    const scaleFactor = pageW / 900;
    const fontSize = Math.max(6, (field.fontSize || 13) * scaleFactor);
    const c = hexToRgbValues(field.color || '#111827');
    const color = rgb(c.r, c.g, c.b);

    if (field.type === 'textarea') {
      const lineHeight = fontSize * 1.25;
      const lines = wrapTextLines(text, font, fontSize, Math.max(10, w - 4));
      let cursorY = yTop - fontSize - 2;
      for (const line of lines) {
        if (cursorY < yBottom) break;
        let drawX = x + 2;
        if (field.align === 'center') {
          drawX = x + Math.max(0, (w - font.widthOfTextAtSize(line, fontSize)) / 2);
        } else if (field.align === 'right') {
          drawX = x + Math.max(0, w - font.widthOfTextAtSize(line, fontSize) - 2);
        }
        page.drawText(line, { x: drawX, y: cursorY, size: fontSize, font, color });
        cursorY -= lineHeight;
      }
    } else {
      const textW = font.widthOfTextAtSize(text, fontSize);
      let drawX = x + 2;
      if (field.align === 'center') {
        drawX = x + (w - textW) / 2;
      } else if (field.align === 'right') {
        drawX = x + w - textW - 2;
      }
      const drawY = yBottom + Math.max(1, (h - fontSize) / 2) + fontSize * 0.15;
      page.drawText(text, { x: drawX, y: drawY, size: fontSize, font, color });
    }
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const safeName = (character.name || 'ficha').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
  triggerBlobDownload(blob, `${safeName}_preenchida.pdf`);
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
