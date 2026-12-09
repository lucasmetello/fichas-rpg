/**
 * Compartilhamento de ficha via hash na URL (#share=...) usando CompressionStream (gzip)
 * e geração de QR Code 100% offline usando ./vendor/qrcode.js.
 */

const QRCODE_LOCAL = new URL('../vendor/qrcode.js', import.meta.url).href;
let qrLibPromise = null;

function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!qrLibPromise) {
    qrLibPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = QRCODE_LOCAL;
      script.async = true;
      script.onload = () => (window.qrcode ? resolve(window.qrcode) : reject(new Error('qrcode.js não carregou.')));
      script.onerror = () => reject(new Error('Falha ao carregar vendor/qrcode.js.'));
      document.head.appendChild(script);
    });
  }
  return qrLibPromise;
}

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function compressString(str) {
  const raw = new TextEncoder().encode(str);
  if (typeof CompressionStream === 'undefined') {
    return 'p.' + bytesToBase64Url(raw);
  }
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return 'z.' + bytesToBase64Url(new Uint8Array(buf));
}

async function decompressString(encoded) {
  const isGzip = encoded.startsWith('z.');
  const payload = encoded.slice(2);
  const bytes = base64UrlToBytes(payload);
  if (!isGzip || typeof DecompressionStream === 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new TextDecoder().decode(buf);
}

export async function createShareUrl(character, template) {
  const cleanValues = {};
  let strippedImages = 0;
  for (const [k, v] of Object.entries(character.values || {})) {
    if (typeof v === 'string' && v.startsWith('data:image/')) {
      strippedImages++;
      continue;
    }
    cleanValues[k] = v;
  }

  const payload = {
    v: 1,
    tId: character.templateId,
    tName: template?.name || '',
    tSys: template?.system || '',
    c: {
      name: character.name,
      campaign: character.campaign || '',
      tags: character.tags || [],
      values: cleanValues,
      session: character.session || null,
      macros: character.macros || [],
    },
  };

  const encoded = await compressString(JSON.stringify(payload));
  const base = `${window.location.origin}${window.location.pathname}`;
  const url = `${base}#share=${encoded}`;
  return { url, strippedImages, length: url.length };
}

export async function parseShareHash(hashStr = window.location.hash) {
  if (!hashStr || !hashStr.startsWith('#share=')) return null;
  const encoded = hashStr.slice('#share='.length).trim();
  if (!encoded) return null;
  const json = await decompressString(encoded);
  const parsed = JSON.parse(json);
  if (!parsed || !parsed.c) throw new Error('Link de ficha inválido.');
  return parsed;
}

export async function renderQrToCanvas(canvas, text) {
  const qrcode = await loadQrLib();
  const qr = qrcode(0, 'L');
  qr.addData(text);
  qr.make();

  const count = qr.getModuleCount();
  const quiet = 3;
  const totalModules = count + quiet * 2;
  const size = 240;
  const cell = size / totalModules;

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#111827';

  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(
          Math.floor((c + quiet) * cell),
          Math.floor((r + quiet) * cell),
          Math.ceil(cell),
          Math.ceil(cell)
        );
      }
    }
  }
}
