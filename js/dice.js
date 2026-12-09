/**
 * Parser e rolador de dados de RPG (100% client-side).
 * Suporta: 1d20+5, d20, 4d6kh3, 2d20kl1, 2d6+1d4-2, espaços e sinal negativo.
 */

export function rollExpression(rawExpr, { label = '', mode = 'normal' } = {}) {
  let expr = String(rawExpr || '').trim().replace(/\s+/g, '');
  if (!expr) throw new Error('Expressão de dados vazia.');

  // Aplica vantagem/desvantagem se solicitado (converte 1d20 ou d20 inicial)
  if (mode === 'adv') {
    expr = expr.replace(/^1?d20(?![k\d])/i, '2d20kh1');
  } else if (mode === 'dis') {
    expr = expr.replace(/^1?d20(?![k\d])/i, '2d20kl1');
  }

  // Tokeniza termos com sinal (+ ou -)
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    let sign = 1;
    if (expr[i] === '+') {
      i++;
    } else if (expr[i] === '-') {
      sign = -1;
      i++;
    } else if (tokens.length > 0) {
      throw new Error(`Operador esperado próximo a "${expr.slice(i)}".`);
    }

    const start = i;
    while (i < expr.length && expr[i] !== '+' && expr[i] !== '-') {
      i++;
    }
    const part = expr.slice(start, i);
    if (!part) throw new Error('Expressão inválida.');
    tokens.push({ sign, part });
  }

  let total = 0;
  let isCrit = false;
  let isFumble = false;
  const partsBreakdown = [];
  const allRolls = [];

  for (let idx = 0; idx < tokens.length; idx++) {
    const { sign, part } = tokens[idx];
    const prefix = idx === 0 ? (sign < 0 ? '-' : '') : sign < 0 ? ' − ' : ' + ';

    const diceMatch = part.match(/^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i);
    if (diceMatch) {
      const count = diceMatch[1] ? parseInt(diceMatch[1], 10) : 1;
      const sides = parseInt(diceMatch[2], 10);
      const keepMode = diceMatch[3] ? diceMatch[3].toLowerCase() : null;
      const keepCount = diceMatch[4] ? parseInt(diceMatch[4], 10) : count;

      if (count < 1 || count > 200) throw new Error('Quantidade de dados deve estar entre 1 e 200.');
      if (sides < 2 || sides > 1000) throw new Error('Lados do dado devem estar entre 2 e 1000.');

      const rawRolls = [];
      for (let r = 0; r < count; r++) {
        rawRolls.push(randomInt(1, sides));
      }

      let keptIndices = new Set(rawRolls.map((_, k) => k));
      if (keepMode && keepCount < count) {
        const indexed = rawRolls.map((val, k) => ({ val, k }));
        indexed.sort((a, b) => (keepMode === 'kh' ? b.val - a.val : a.val - b.val));
        keptIndices = new Set(indexed.slice(0, Math.max(1, keepCount)).map((x) => x.k));
      }

      let subtotal = 0;
      const formattedDice = rawRolls.map((val, k) => {
        const kept = keptIndices.has(k);
        if (kept) subtotal += val;
        return { val, kept };
      });

      // Detectar crítico/falha crítica em d20 mantidos
      if (sides === 20) {
        const keptVals = formattedDice.filter((d) => d.kept).map((d) => d.val);
        if (keptVals.includes(20)) isCrit = true;
        if (keptVals.includes(1) && !isCrit) isFumble = true;
      }

      total += sign * subtotal;
      allRolls.push({ count, sides, keepMode, keepCount, dice: formattedDice, subtotal: sign * subtotal });

      const diceText = formattedDice
        .map((d) => (d.kept ? String(d.val) : `~${d.val}~`))
        .join(', ');
      partsBreakdown.push(`${prefix}[${diceText}]`);
    } else if (/^\d+$/.test(part)) {
      const num = parseInt(part, 10);
      total += sign * num;
      partsBreakdown.push(`${prefix}${num}`);
    } else {
      throw new Error(`Termo não reconhecido: "${part}". Use formatos como 1d20+5 ou 4d6kh3.`);
    }
  }

  return {
    id: `roll_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: label || rawExpr,
    expression: expr,
    mode,
    total,
    breakdown: partsBreakdown.join(''),
    rolls: allRolls,
    isCrit,
    isFumble,
    timestamp: Date.now(),
  };
}

export function buildFieldRollExpression(field, rawFieldValue) {
  const num = parseFloat(String(rawFieldValue || '0').replace(',', '.'));
  const val = Number.isFinite(num) ? Math.trunc(num) : 0;
  const tplExpr = (field.rollFormula || '1d20+@self').trim();

  if (tplExpr.includes('@self')) {
    const replacement = val >= 0 ? String(val) : String(val);
    return tplExpr
      .replace(/@self/gi, replacement)
      .replace(/\+\-/g, '-')
      .replace(/\-\-/g, '+')
      .replace(/\+\+/g, '+');
  }
  return tplExpr;
}

function randomInt(min, max) {
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return min + (arr[0] % (max - min + 1));
  }
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
