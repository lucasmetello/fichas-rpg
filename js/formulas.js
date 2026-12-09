/**
 * Avaliador seguro de fórmulas matemáticas para campos calculados (sem eval).
 * Suporta:
 *  - Referências: @field_id ou @nome_do_campo (normalizado sem acentos)
 *  - Operadores: + - * / % ( )
 *  - Funções: floor(x), ceil(x), round(x), abs(x), min(a,b), max(a,b), mod(x)
 *  - Prefixo opcional "+" no início da fórmula (ex.: "+mod(@forca)") para exibir sinal "+3"
 */

export function normalizeFieldKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function buildFieldValueLookup(fields, values) {
  const map = new Map();
  for (const f of fields) {
    const raw = values?.[f.id] ?? f.defaultValue ?? '';
    const num = parseNumeric(raw);
    map.set(f.id.toLowerCase(), num);
    const normName = normalizeFieldKey(f.name);
    if (normName && !map.has(normName)) {
      map.set(normName, num);
    }
  }
  return map;
}

function parseNumeric(val) {
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val || '')
    .trim()
    .replace(',', '.')
    .match(/^[+-]?\d+(?:\.\d+)?/);
  return cleaned ? parseFloat(cleaned[0]) : 0;
}

export function evaluateFormula(formulaStr, lookupMap) {
  let raw = String(formulaStr || '').trim();
  if (!raw) return '';

  let showSign = false;
  if (raw.startsWith('=')) raw = raw.slice(1).trim();
  if (raw.startsWith('+mod(') || raw.startsWith('+(')) {
    showSign = true;
    raw = raw.slice(1).trim();
  }

  // Substitui @referencias por números
  const resolved = raw.replace(/@([a-zA-Z0-9_À-ÿ]+)/g, (_, ref) => {
    const key = normalizeFieldKey(ref);
    const val = lookupMap.get(ref.toLowerCase()) ?? lookupMap.get(key) ?? 0;
    return String(val);
  });

  try {
    const tokens = tokenize(resolved);
    const parser = new Parser(tokens);
    const result = parser.parseExpression();
    if (parser.pos < tokens.length) return '';
    if (!Number.isFinite(result)) return '';
    const rounded = Math.round(result * 100) / 100;
    if (showSign && rounded >= 0) return `+${rounded}`;
    return String(rounded);
  } catch {
    return '';
  }
}

function tokenize(str) {
  const tokens = [];
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < str.length && /[0-9.]/.test(str[i])) num += str[i++];
      tokens.push({ type: 'num', value: parseFloat(num) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < str.length && /[a-zA-Z0-9_]/.test(str[i])) id += str[i++];
      tokens.push({ type: 'id', value: id.toLowerCase() });
      continue;
    }
    if ('+-*/%(),'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Caractere inválido: ${ch}`);
  }
  return tokens;
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek() {
    return this.tokens[this.pos] || null;
  }

  consume(expectedValue) {
    const t = this.tokens[this.pos];
    if (expectedValue && (!t || t.value !== expectedValue)) {
      throw new Error(`Esperado ${expectedValue}`);
    }
    this.pos++;
    return t;
  }

  parseExpression() {
    let left = this.parseTerm();
    while (this.peek() && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      const right = this.parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  parseTerm() {
    let left = this.parseUnary();
    while (this.peek() && ['*', '/', '%'].includes(this.peek().value)) {
      const op = this.consume().value;
      const right = this.parseUnary();
      if (op === '*') left *= right;
      else if (op === '/') left = right === 0 ? 0 : left / right;
      else left = right === 0 ? 0 : left % right;
    }
    return left;
  }

  parseUnary() {
    if (this.peek() && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      const val = this.parseUnary();
      return op === '-' ? -val : val;
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const t = this.peek();
    if (!t) throw new Error('Fim inesperado');

    if (t.type === 'num') {
      this.consume();
      return t.value;
    }

    if (t.type === 'op' && t.value === '(') {
      this.consume('(');
      const val = this.parseExpression();
      this.consume(')');
      return val;
    }

    if (t.type === 'id') {
      const fnName = this.consume().value;
      this.consume('(');
      const args = [];
      if (this.peek() && this.peek().value !== ')') {
        args.push(this.parseExpression());
        while (this.peek() && this.peek().value === ',') {
          this.consume(',');
          args.push(this.parseExpression());
        }
      }
      this.consume(')');
      return applyFunc(fnName, args);
    }

    throw new Error('Token inesperado');
  }
}

function applyFunc(name, args) {
  const a = args[0] ?? 0;
  switch (name) {
    case 'floor':
      return Math.floor(a);
    case 'ceil':
      return Math.ceil(a);
    case 'round':
      return Math.round(a);
    case 'abs':
      return Math.abs(a);
    case 'min':
      return Math.min(...args);
    case 'max':
      return Math.max(...args);
    case 'mod':
      return Math.floor((a - 10) / 2);
    default:
      throw new Error(`Função desconhecida: ${name}`);
  }
}
