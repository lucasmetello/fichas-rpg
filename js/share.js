/**
 * Compartilhamento de ficha via hash na URL (#share=...) usando CompressionStream (gzip)
 * e geração de QR Code client-side.
 */

const QRCODE_CDN = 'https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm';
let qrLibPromise = null;

async function getQrLib() {
  if (!qrLibPromise) {
    qrLibPromise = import(QRCODE_CDN).then((m) => m.default || m);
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
  // Remove imagens dataURL muito grandes para manter o link/QR leve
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
  const QRCode = await getQrLib();
  await QRCode.toCanvas(canvas, text, {
    width: 240,
    margin: 2,
    color: { dark: '#111827', light: '#ffffff' },
    errorCorrectionLevel: 'L',
  });
}
