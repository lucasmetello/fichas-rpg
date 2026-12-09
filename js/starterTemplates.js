/**
 * Galeria de modelos prontos (gerados 100% client-side com pdf-lib).
 * Permite importar fichas originais prontas para jogar em 1 clique,
 * já com campos mapeados, fórmulas automáticas e atributos roláveis.
 */

import { getPdfLib } from './pdfExport.js';
import { generateId } from './db.js';

export const STARTER_CATALOG = [
  {
    id: 'starter_d20_fantasy',
    name: 'Ficha Fantasia D20 (Com Fórmulas)',
    system: 'Fantasia D20',
    description: 'Atributos com modificadores automáticos (mod), rolagens 1d20 integradas, combate, retrato e inventário.',
    badge: 'Clássico',
    build: buildFantasyD20Template,
  },
  {
    id: 'starter_investigation',
    name: 'Ficha Investigação & Terror',
    system: 'Investigação / Terror',
    description: 'Focada em mistério: Sanidade, PV, PE, perícias investigativas roláveis, retrato e caderno de pistas.',
    badge: 'Terror',
    build: buildInvestigationTemplate,
  },
  {
    id: 'starter_scifi',
    name: 'Ficha Sci-Fi / Cyberpunk',
    system: 'Cyberpunk / Sci-Fi',
    description: 'Atributos futuristas, blindagem, implantes cibernéticos, armas, créditos e dossiê de missão.',
    badge: 'Sci-Fi',
    build: buildSciFiTemplate,
  },
];

async function createBasePage(title, subtitle, accentRgb) {
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]); // A4 em pontos
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const W = 595;
  const H = 842;

  // Cabeçalho
  page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: rgb(...accentRgb) });
  page.drawText(title, { x: 28, y: H - 36, size: 18, font: bold, color: rgb(1, 1, 1) });
  page.drawText(subtitle, { x: 28, y: H - 52, size: 9, font, color: rgb(0.88, 0.9, 0.96) });

  // Helper para desenhar caixa em coordenadas % (top-left)
  function drawBox(xPct, yPct, wPct, hPct, label = '', fillRgb = [0.97, 0.98, 0.99]) {
    const x = (xPct / 100) * W;
    const w = (wPct / 100) * W;
    const h = (hPct / 100) * H;
    const y = H - (yPct / 100) * H - h;
    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      color: rgb(...fillRgb),
      borderColor: rgb(0.75, 0.78, 0.85),
      borderWidth: 1,
    });
    if (label) {
      page.drawText(label, {
        x: x + 4,
        y: y + h + 3,
        size: 7.5,
        font: bold,
        color: rgb(0.28, 0.32, 0.42),
      });
    }
  }

  return { pdfDoc, page, font, bold, rgb, drawBox, W, H };
}

async function buildFantasyD20Template() {
  const { pdfDoc, drawBox } = await createBasePage(
    'FICHA DE PERSONAGEM - FANTASIA D20',
    'Modelo pronto com modificadores automaticos e rolagens integradas',
    [0.18, 0.14, 0.35]
  );

  const fields = [];

  // Identificação
  const headerFields = [
    { id: 'nome', name: 'Nome do Personagem', x: 5, y: 10.5, w: 36, h: 3.2 },
    { id: 'classe', name: 'Classe / Nivel', x: 43, y: 10.5, w: 26, h: 3.2 },
    { id: 'raca', name: 'Raca / Origem', x: 71, y: 10.5, w: 24, h: 3.2 },
  ];
  for (const hf of headerFields) {
    drawBox(hf.x, hf.y, hf.w, hf.h, hf.name.toUpperCase());
    fields.push({
      id: hf.id,
      name: hf.name,
      page: 1,
      type: 'text',
      x: hf.x,
      y: hf.y,
      width: hf.w,
      height: hf.h,
      fontSize: 13,
      align: 'left',
      bold: hf.id === 'nome',
    });
  }

  // Retrato
  drawBox(71, 16.5, 24, 21, 'RETRATO');
  fields.push({
    id: 'retrato',
    name: 'Retrato',
    page: 1,
    type: 'image',
    x: 71,
    y: 16.5,
    width: 24,
    height: 21,
    fontSize: 12,
    align: 'center',
  });

  // 6 Atributos + Modificadores calculados e roláveis
  const attrs = [
    ['forca', 'FOR'],
    ['destreza', 'DES'],
    ['constituicao', 'CON'],
    ['inteligencia', 'INT'],
    ['sabedoria', 'SAB'],
    ['carisma', 'CAR'],
  ];

  attrs.forEach(([key, label], idx) => {
    const rowY = 16.5 + idx * 8.2;
    drawBox(5, rowY, 13, 6.2, label, [0.95, 0.94, 0.99]);
    fields.push({
      id: key,
      name: label,
      page: 1,
      type: 'text',
      x: 5,
      y: rowY,
      width: 13,
      height: 3.4,
      fontSize: 15,
      align: 'center',
      bold: true,
      defaultValue: '10',
    });
    fields.push({
      id: `mod_${key}`,
      name: `Mod ${label}`,
      page: 1,
      type: 'text',
      x: 5,
      y: rowY + 3.4,
      width: 13,
      height: 2.6,
      fontSize: 11,
      align: 'center',
      color: '#4c1d95',
      formula: `+mod(@${key})`,
      rollable: true,
      rollFormula: '1d20+@self',
    });
  });

  // Combate (CA, Iniciativa, Deslocamento, PV)
  const combat = [
    { id: 'ca', name: 'CA', x: 21, y: 16.5, w: 14, h: 5.5, rollable: false },
    {
      id: 'iniciativa',
      name: 'Iniciativa',
      x: 37,
      y: 16.5,
      w: 15,
      h: 5.5,
      formula: '+mod(@destreza)',
      rollable: true,
      rollFormula: '1d20+@self',
    },
    { id: 'deslocamento', name: 'Deslocamento', x: 54, y: 16.5, w: 15, h: 5.5 },
    { id: 'pv_max', name: 'PV Maximo', x: 21, y: 24.5, w: 23, h: 4.5 },
    { id: 'pv_atual', name: 'PV Atual', x: 46, y: 24.5, w: 23, h: 4.5 },
    { id: 'bonus_prof', name: 'Bonus Proficiencia', x: 21, y: 31.5, w: 23, h: 4.5, defaultValue: '+2' },
    { id: 'xp', name: 'Experiencia (XP)', x: 46, y: 31.5, w: 23, h: 4.5 },
  ];

  for (const c of combat) {
    drawBox(c.x, c.y, c.w, c.h, c.name.toUpperCase());
    fields.push({
      id: c.id,
      name: c.name,
      page: 1,
      type: 'text',
      x: c.x,
      y: c.y,
      width: c.w,
      height: c.h,
      fontSize: 16,
      align: 'center',
      bold: true,
      ...(c.formula ? { formula: c.formula } : {}),
      ...(c.rollable ? { rollable: true, rollFormula: c.rollFormula } : {}),
      ...(c.defaultValue ? { defaultValue: c.defaultValue } : {}),
    });
  }

  // Áreas grandes: Ataques, Habilidades/Magias, Equipamentos, História
  const areas = [
    { id: 'ataques', name: 'Ataques & Magias', x: 21, y: 39.5, w: 74, h: 17 },
    { id: 'habilidades', name: 'Caracteristicas & Talentos', x: 21, y: 59, w: 36, h: 35 },
    { id: 'equipamentos', name: 'Equipamentos & Tesouros', x: 59, y: 59, w: 36, h: 35 },
    { id: 'pericias', name: 'Pericias & Idiomas', x: 5, y: 67.5, w: 14, h: 26.5 },
  ];

  for (const a of areas) {
    drawBox(a.x, a.y, a.w, a.h, a.name.toUpperCase());
    fields.push({
      id: a.id,
      name: a.name,
      page: 1,
      type: 'textarea',
      x: a.x,
      y: a.y,
      width: a.w,
      height: a.h,
      fontSize: 11,
      align: 'left',
    });
  }

  const bytes = await pdfDoc.save();
  return {
    id: generateId('tpl'),
    name: 'Ficha Fantasia D20 (Modelo Pronto)',
    system: 'Fantasia D20',
    pageCount: 1,
    pageAspects: [595 / 842],
    fields,
    pdfData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

async function buildInvestigationTemplate() {
  const { pdfDoc, drawBox } = await createBasePage(
    'DOSSIE DE INVESTIGADOR - TERROR & MISTERIO',
    'Sanidade, Pontos de Esforco, Pericias Investigativas e Caderno de Pistas',
    [0.24, 0.08, 0.12]
  );

  const fields = [];
  const top = [
    { id: 'nome', name: 'Nome do Investigador', x: 5, y: 10.5, w: 38, h: 3.2 },
    { id: 'ocupacao', name: 'Ocupacao / Origem', x: 45, y: 10.5, w: 28, h: 3.2 },
    { id: 'idade', name: 'Idade', x: 75, y: 10.5, w: 20, h: 3.2 },
  ];
  for (const t of top) {
    drawBox(t.x, t.y, t.w, t.h, t.name.toUpperCase());
    fields.push({
      id: t.id,
      name: t.name,
      page: 1,
      type: 'text',
      x: t.x,
      y: t.y,
      width: t.w,
      height: t.h,
      fontSize: 13,
      align: 'left',
    });
  }

  drawBox(71, 16.5, 24, 22, 'FOTO / RETRATO');
  fields.push({
    id: 'retrato',
    name: 'Retrato',
    page: 1,
    type: 'image',
    x: 71,
    y: 16.5,
    width: 24,
    height: 22,
    fontSize: 12,
    align: 'center',
  });

  const stats = [
    { id: 'pv', name: 'Pontos de Vida', x: 5, y: 16.5, w: 20, h: 5 },
    { id: 'san', name: 'Sanidade', x: 27, y: 16.5, w: 20, h: 5 },
    { id: 'pe', name: 'Pontos de Esforco', x: 49, y: 16.5, w: 20, h: 5 },
    { id: 'for', name: 'Forca', x: 5, y: 24.5, w: 12, h: 5, rollable: true, rollFormula: '1d20+@self' },
    { id: 'agi', name: 'Agilidade', x: 18.5, y: 24.5, w: 12, h: 5, rollable: true, rollFormula: '1d20+@self' },
    { id: 'int', name: 'Intelecto', x: 32, y: 24.5, w: 12, h: 5, rollable: true, rollFormula: '1d20+@self' },
    { id: 'pre', name: 'Presenca', x: 45.5, y: 24.5, w: 12, h: 5, rollable: true, rollFormula: '1d20+@self' },
    { id: 'vig', name: 'Vigor', x: 59, y: 24.5, w: 10, h: 5, rollable: true, rollFormula: '1d20+@self' },
  ];
  for (const s of stats) {
    drawBox(s.x, s.y, s.w, s.h, s.name.toUpperCase());
    fields.push({
      id: s.id,
      name: s.name,
      page: 1,
      type: 'text',
      x: s.x,
      y: s.y,
      width: s.w,
      height: s.h,
      fontSize: 15,
      align: 'center',
      bold: true,
      ...(s.rollable ? { rollable: true, rollFormula: s.rollFormula } : {}),
    });
  }

  const areas = [
    { id: 'pericias', name: 'Pericias & Especializacoes', x: 5, y: 32.5, w: 64, h: 24 },
    { id: 'pistas', name: 'Caderno de Pistas & Misterios', x: 5, y: 59, w: 44, h: 35 },
    { id: 'inventario', name: 'Inventario & Armas', x: 51, y: 59, w: 44, h: 17 },
    { id: 'traumas', name: 'Traumas, Fobias & Rituais', x: 51, y: 78.5, w: 44, h: 15.5 },
  ];
  for (const a of areas) {
    drawBox(a.x, a.y, a.w, a.h, a.name.toUpperCase());
    fields.push({
      id: a.id,
      name: a.name,
      page: 1,
      type: 'textarea',
      x: a.x,
      y: a.y,
      width: a.w,
      height: a.h,
      fontSize: 11,
      align: 'left',
    });
  }

  const bytes = await pdfDoc.save();
  return {
    id: generateId('tpl'),
    name: 'Ficha Investigação & Terror',
    system: 'Investigação / Terror',
    pageCount: 1,
    pageAspects: [595 / 842],
    fields,
    pdfData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

async function buildSciFiTemplate() {
  const { pdfDoc, drawBox } = await createBasePage(
    'TERMINAL DE AGENTE - SCI-FI / CYBERPUNK',
    'Atributos, Blindagem, Implantes Ciberneticos e Dossie de Operacoes',
    [0.05, 0.22, 0.28]
  );

  const fields = [];
  const top = [
    { id: 'codinome', name: 'Codinome / Agente', x: 5, y: 10.5, w: 36, h: 3.2 },
    { id: 'funcao', name: 'Funcao / Especialidade', x: 43, y: 10.5, w: 28, h: 3.2 },
    { id: 'creditos', name: 'Creditos', x: 73, y: 10.5, w: 22, h: 3.2 },
  ];
  for (const t of top) {
    drawBox(t.x, t.y, t.w, t.h, t.name.toUpperCase());
    fields.push({
      id: t.id,
      name: t.name,
      page: 1,
      type: 'text',
      x: t.x,
      y: t.y,
      width: t.w,
      height: t.h,
      fontSize: 13,
      align: 'left',
    });
  }

  drawBox(71, 16.5, 24, 21, 'ID VISUAL');
  fields.push({
    id: 'retrato',
    name: 'Retrato',
    page: 1,
    type: 'image',
    x: 71,
    y: 16.5,
    width: 24,
    height: 21,
    fontSize: 12,
    align: 'center',
  });

  const stats = [
    { id: 'hp', name: 'Integridade (PV)', x: 5, y: 16.5, w: 20, h: 5 },
    { id: 'blindagem', name: 'Blindagem', x: 27, y: 16.5, w: 20, h: 5 },
    { id: 'humanidade', name: 'Humanidade / Neural', x: 49, y: 16.5, w: 20, h: 5 },
    { id: 'reflexos', name: 'Reflexos', x: 5, y: 24.5, w: 15, h: 5, rollable: true, rollFormula: '1d10+@self' },
    { id: 'tecnica', name: 'Tecnica', x: 21.5, y: 24.5, w: 15, h: 5, rollable: true, rollFormula: '1d10+@self' },
    { id: 'corpo', name: 'Corpo', x: 38, y: 24.5, w: 15, h: 5, rollable: true, rollFormula: '1d10+@self' },
    { id: 'empatia', name: 'Empatia', x: 54.5, y: 24.5, w: 14.5, h: 5, rollable: true, rollFormula: '1d10+@self' },
  ];
  for (const s of stats) {
    drawBox(s.x, s.y, s.w, s.h, s.name.toUpperCase());
    fields.push({
      id: s.id,
      name: s.name,
      page: 1,
      type: 'text',
      x: s.x,
      y: s.y,
      width: s.w,
      height: s.h,
      fontSize: 15,
      align: 'center',
      bold: true,
      ...(s.rollable ? { rollable: true, rollFormula: s.rollFormula } : {}),
    });
  }

  const areas = [
    { id: 'cibernetica', name: 'Implantes & Cibernetica', x: 5, y: 32.5, w: 64, h: 24 },
    { id: 'armas', name: 'Arsenal & Programas', x: 5, y: 59, w: 44, h: 35 },
    { id: 'contatos', name: 'Contatos, Faccoes & Missao', x: 51, y: 59, w: 44, h: 35 },
  ];
  for (const a of areas) {
    drawBox(a.x, a.y, a.w, a.h, a.name.toUpperCase());
    fields.push({
      id: a.id,
      name: a.name,
      page: 1,
      type: 'textarea',
      x: a.x,
      y: a.y,
      width: a.w,
      height: a.h,
      fontSize: 11,
      align: 'left',
    });
  }

  const bytes = await pdfDoc.save();
  return {
    id: generateId('tpl'),
    name: 'Ficha Sci-Fi / Cyberpunk',
    system: 'Cyberpunk / Sci-Fi',
    pageCount: 1,
    pageAspects: [595 / 842],
    fields,
    pdfData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}
