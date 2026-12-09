/**
 * Painel lateral de Mesa (Session Drawer) na visualização da ficha:
 *  - Aba Dados: rolador completo, botões rápidos, macros do personagem e histórico
 *  - Aba Sessão: PV/PM/Sanidade, condições ativas, contadores/slots e anotações
 *  - Aba Versões: snapshots/pontos de restauração do personagem
 */

import { rollExpression } from './dice.js';
import { generateId } from './db.js';

const PRESET_CONDITIONS = [
  'Concentrando',
  'Envenenado',
  'Caído',
  'Atordoado',
  'Invisível',
  'Exausto',
  'Sangrando',
  'Assustado',
];

export function ensureSessionDefaults(char) {
  if (!char.session) {
    char.session = {
      hp: { current: 20, max: 20 },
      mp: { current: 10, max: 10 },
      san: { current: 100, max: 100 },
      conditions: [],
      counters: [],
      notes: '',
    };
  }
  if (!Array.isArray(char.macros)) char.macros = [];
  if (!Array.isArray(char.snapshots)) char.snapshots = [];
  return char;
}

export function createSessionDrawer({ onChange, onRestoreSnapshot, onRollBroadcast, onToast }) {
  const drawerEl = document.getElementById('sheet-drawer');
  const tabBtns = drawerEl.querySelectorAll('.drawer-tab');
  const panels = {
    dice: document.getElementById('drawer-panel-dice'),
    tracker: document.getElementById('drawer-panel-tracker'),
    snapshots: document.getElementById('drawer-panel-snapshots'),
  };

  // Dice controls
  const diceInput = document.getElementById('dice-expr-input');
  const diceModeSelect = document.getElementById('dice-mode-select');
  const btnRoll = document.getElementById('btn-dice-roll');
  const diceResultEl = document.getElementById('dice-last-result');
  const diceHistoryEl = document.getElementById('dice-history-list');
  const macrosListEl = document.getElementById('dice-macros-list');
  const macroNameInput = document.getElementById('macro-name-input');
  const macroExprInput = document.getElementById('macro-expr-input');
  const btnAddMacro = document.getElementById('btn-add-macro');

  // Tracker controls
  const barsContainer = document.getElementById('tracker-bars');
  const conditionsListEl = document.getElementById('tracker-conditions');
  const customConditionInput = document.getElementById('tracker-custom-condition');
  const btnAddCondition = document.getElementById('btn-add-condition');
  const countersListEl = document.getElementById('tracker-counters');
  const counterNameInput = document.getElementById('counter-name-input');
  const counterMaxInput = document.getElementById('counter-max-input');
  const btnAddCounter = document.getElementById('btn-add-counter');
  const sessionNotesInput = document.getElementById('tracker-session-notes');

  // Snapshots controls
  const snapshotNameInput = document.getElementById('snapshot-name-input');
  const btnSaveSnapshot = document.getElementById('btn-save-snapshot');
  const snapshotsListEl = document.getElementById('snapshots-list');

  let currentChar = null;
  let rollHistory = [];
  let activeTab = 'dice';

  function setTab(tabName) {
    activeTab = tabName;
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.dtab === tabName));
    Object.entries(panels).forEach(([k, el]) => {
      if (el) el.classList.toggle('hidden', k !== tabName);
    });
  }

  tabBtns.forEach((b) => b.addEventListener('click', () => setTab(b.dataset.dtab)));

  function toggle(forceOpen) {
    if (typeof forceOpen === 'boolean') {
      drawerEl.classList.toggle('hidden', !forceOpen);
    } else {
      drawerEl.classList.toggle('hidden');
    }
    return !drawerEl.classList.contains('hidden');
  }

  function isOpen() {
    return !drawerEl.classList.contains('hidden');
  }

  // --- Dice Logic ---

  function performRoll(expr, label = '', overrideMode = null) {
    const mode = overrideMode || diceModeSelect.value || 'normal';
    try {
      const res = rollExpression(expr, { label: label || expr, mode });
      rollHistory.unshift(res);
      if (rollHistory.length > 30) rollHistory.pop();
      renderLastRoll(res);
      renderRollHistory();
      if (onRollBroadcast) onRollBroadcast(res);
      return res;
    } catch (err) {
      onToast(err.message || 'Expressão de dados inválida.', 'error');
      return null;
    }
  }

  function renderLastRoll(res) {
    if (!res) {
      diceResultEl.innerHTML = '<span class="muted">Role um dado para ver o resultado</span>';
      diceResultEl.className = 'dice-result-box';
      return;
    }
    const tag = res.isCrit ? ' <span class="crit-badge">CRÍTICO!</span>' : res.isFumble ? ' <span class="fumble-badge">FALHA!</span>' : '';
    diceResultEl.className = `dice-result-box${res.isCrit ? ' is-crit' : res.isFumble ? ' is-fumble' : ''}`;
    diceResultEl.innerHTML = `
      <div class="dice-result-label">${escapeHtml(res.label)}${tag}</div>
      <div class="dice-result-total">${res.total}</div>
      <div class="dice-result-breakdown">${escapeHtml(res.expression)} → ${escapeHtml(res.breakdown)}</div>
    `;
  }

  function renderRollHistory() {
    diceHistoryEl.innerHTML = '';
    if (rollHistory.length === 0) {
      diceHistoryEl.innerHTML = '<div class="muted small">Nenhuma rolagem ainda.</div>';
      return;
    }
    for (const r of rollHistory.slice(0, 12)) {
      const row = document.createElement('div');
      row.className = `roll-history-item${r.isCrit ? ' is-crit' : r.isFumble ? ' is-fumble' : ''}`;
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(r.label)}</strong>
          <div class="muted small">${escapeHtml(r.breakdown)}</div>
        </div>
        <span class="roll-history-total">${r.total}</span>
      `;
      diceHistoryEl.appendChild(row);
    }
  }

  function renderMacros() {
    macrosListEl.innerHTML = '';
    if (!currentChar || !currentChar.macros.length) {
      macrosListEl.innerHTML = '<div class="muted small">Salve atalhos como "Espada: 1d20+6".</div>';
      return;
    }
    for (const m of currentChar.macros) {
      const item = document.createElement('div');
      item.className = 'macro-item';
      item.innerHTML = `
        <button type="button" class="btn btn-secondary btn-sm macro-roll-btn">
          🎲 ${escapeHtml(m.name)} <span class="muted">(${escapeHtml(m.expr)})</span>
        </button>
        <button type="button" class="btn btn-ghost btn-sm macro-del-btn" title="Remover macro">✕</button>
      `;
      item.querySelector('.macro-roll-btn').addEventListener('click', () => performRoll(m.expr, m.name));
      item.querySelector('.macro-del-btn').addEventListener('click', () => {
        currentChar.macros = currentChar.macros.filter((x) => x.id !== m.id);
        renderMacros();
        onChange();
      });
      macrosListEl.appendChild(item);
    }
  }

  btnRoll.addEventListener('click', () => {
    const expr = diceInput.value.trim() || '1d20';
    performRoll(expr, expr);
  });

  diceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      btnRoll.click();
    }
  });

  drawerEl.querySelectorAll('[data-quick-die]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const die = btn.dataset.quickDie;
      performRoll(`1${die}`, `1${die}`);
    });
  });

  btnAddMacro.addEventListener('click', () => {
    if (!currentChar) return;
    const name = macroNameInput.value.trim();
    const expr = macroExprInput.value.trim();
    if (!name || !expr) {
      onToast('Preencha o nome e a fórmula da macro (ex.: 1d20+5).', 'error');
      return;
    }
    currentChar.macros.push({ id: generateId('mac'), name, expr });
    macroNameInput.value = '';
    macroExprInput.value = '';
    renderMacros();
    onChange();
  });

  // --- Session Tracker Logic ---

  function renderBars() {
    barsContainer.innerHTML = '';
    if (!currentChar) return;
    const defs = [
      { key: 'hp', label: 'PV (Vida)', cls: 'bar-hp' },
      { key: 'mp', label: 'PM / PE', cls: 'bar-mp' },
      { key: 'san', label: 'Sanidade', cls: 'bar-san' },
    ];
    for (const d of defs) {
      const stat = currentChar.session[d.key] || { current: 10, max: 10 };
      currentChar.session[d.key] = stat;
      const pct = stat.max > 0 ? Math.max(0, Math.min(100, (stat.current / stat.max) * 100)) : 0;

      const wrap = document.createElement('div');
      wrap.className = 'stat-tracker-card';
      wrap.innerHTML = `
        <div class="stat-tracker-head">
          <strong>${d.label}</strong>
          <div class="stat-tracker-inputs">
            <input type="number" class="input input-xs stat-cur" value="${stat.current}" aria-label="${d.label} atual" />
            <span>/</span>
            <input type="number" class="input input-xs stat-max" value="${stat.max}" aria-label="${d.label} máximo" />
          </div>
        </div>
        <div class="stat-bar-track"><div class="stat-bar-fill ${d.cls}" style="width:${pct}%"></div></div>
        <div class="stat-quick-btns">
          <button type="button" class="btn btn-ghost btn-xs" data-delta="-5">-5</button>
          <button type="button" class="btn btn-ghost btn-xs" data-delta="-1">-1</button>
          <button type="button" class="btn btn-ghost btn-xs" data-delta="1">+1</button>
          <button type="button" class="btn btn-ghost btn-xs" data-delta="5">+5</button>
        </div>
      `;

      const curInput = wrap.querySelector('.stat-cur');
      const maxInput = wrap.querySelector('.stat-max');
      const fill = wrap.querySelector('.stat-bar-fill');

      const syncStat = () => {
        stat.current = parseInt(curInput.value, 10) || 0;
        stat.max = Math.max(0, parseInt(maxInput.value, 10) || 0);
        const p = stat.max > 0 ? Math.max(0, Math.min(100, (stat.current / stat.max) * 100)) : 0;
        fill.style.width = `${p}%`;
        onChange();
      };

      curInput.addEventListener('change', syncStat);
      maxInput.addEventListener('change', syncStat);
      wrap.querySelectorAll('[data-delta]').forEach((b) => {
        b.addEventListener('click', () => {
          const delta = parseInt(b.dataset.delta, 10);
          curInput.value = String((parseInt(curInput.value, 10) || 0) + delta);
          syncStat();
        });
      });

      barsContainer.appendChild(wrap);
    }
  }

  function renderConditions() {
    conditionsListEl.innerHTML = '';
    if (!currentChar) return;
    const active = new Set(currentChar.session.conditions || []);
    const allConds = [...new Set([...PRESET_CONDITIONS, ...active])];

    for (const cond of allConds) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `cond-chip${active.has(cond) ? ' active' : ''}`;
      chip.textContent = cond;
      chip.addEventListener('click', () => {
        if (active.has(cond)) active.delete(cond);
        else active.add(cond);
        currentChar.session.conditions = Array.from(active);
        renderConditions();
        onChange();
      });
      conditionsListEl.appendChild(chip);
    }
  }

  btnAddCondition.addEventListener('click', () => {
    if (!currentChar) return;
    const val = customConditionInput.value.trim();
    if (!val) return;
    if (!currentChar.session.conditions.includes(val)) {
      currentChar.session.conditions.push(val);
    }
    customConditionInput.value = '';
    renderConditions();
    onChange();
  });

  function renderCounters() {
    countersListEl.innerHTML = '';
    if (!currentChar) return;
    if (!currentChar.session.counters.length) {
      countersListEl.innerHTML = '<div class="muted small">Ex.: Espaços de Magia, Flechas, Pontos de Sorte.</div>';
      return;
    }

    for (const c of currentChar.session.counters) {
      const row = document.createElement('div');
      row.className = 'counter-row';
      row.innerHTML = `
        <div class="counter-info">
          <strong>${escapeHtml(c.name)}</strong>
          <span class="muted small">${c.current} / ${c.max}</span>
        </div>
        <div class="counter-actions">
          <button type="button" class="btn btn-icon btn-xs" data-act="dec">−</button>
          <button type="button" class="btn btn-icon btn-xs" data-act="inc">+</button>
          <button type="button" class="btn btn-ghost btn-xs" data-act="del" title="Remover">✕</button>
        </div>
      `;
      row.querySelector('[data-act="dec"]').addEventListener('click', () => {
        c.current = Math.max(0, c.current - 1);
        renderCounters();
        onChange();
      });
      row.querySelector('[data-act="inc"]').addEventListener('click', () => {
        c.current = Math.min(c.max, c.current + 1);
        renderCounters();
        onChange();
      });
      row.querySelector('[data-act="del"]').addEventListener('click', () => {
        currentChar.session.counters = currentChar.session.counters.filter((x) => x.id !== c.id);
        renderCounters();
        onChange();
      });
      countersListEl.appendChild(row);
    }
  }

  btnAddCounter.addEventListener('click', () => {
    if (!currentChar) return;
    const name = counterNameInput.value.trim();
    const max = Math.max(1, parseInt(counterMaxInput.value, 10) || 4);
    if (!name) return;
    currentChar.session.counters.push({ id: generateId('cnt'), name, current: max, max });
    counterNameInput.value = '';
    renderCounters();
    onChange();
  });

  sessionNotesInput.addEventListener('input', () => {
    if (!currentChar) return;
    currentChar.session.notes = sessionNotesInput.value;
    onChange();
  });

  // --- Snapshots Logic ---

  function renderSnapshots() {
    snapshotsListEl.innerHTML = '';
    if (!currentChar) return;
    if (!currentChar.snapshots.length) {
      snapshotsListEl.innerHTML = '<div class="muted small">Nenhum ponto de restauração salvo ainda.</div>';
      return;
    }

    for (const snap of currentChar.snapshots) {
      const card = document.createElement('div');
      card.className = 'snapshot-item';
      const dateStr = new Date(snap.createdAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      card.innerHTML = `
        <div>
          <strong>${escapeHtml(snap.name)}</strong>
          <div class="muted small">${dateStr}</div>
        </div>
        <div class="snapshot-actions">
          <button type="button" class="btn btn-secondary btn-xs" data-act="restore">Restaurar</button>
          <button type="button" class="btn btn-danger btn-xs" data-act="del">✕</button>
        </div>
      `;
      card.querySelector('[data-act="restore"]').addEventListener('click', () => {
        if (!confirm(`Restaurar a ficha para a versão "${snap.name}"?`)) return;
        onRestoreSnapshot(snap);
      });
      card.querySelector('[data-act="del"]').addEventListener('click', () => {
        currentChar.snapshots = currentChar.snapshots.filter((x) => x.id !== snap.id);
        renderSnapshots();
        onChange();
      });
      snapshotsListEl.appendChild(card);
    }
  }

  btnSaveSnapshot.addEventListener('click', () => {
    if (!currentChar) return;
    const label =
      snapshotNameInput.value.trim() ||
      `Backup ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    const snap = {
      id: generateId('snap'),
      name: label,
      createdAt: Date.now(),
      values: JSON.parse(JSON.stringify(currentChar.values || {})),
      session: JSON.parse(JSON.stringify(currentChar.session || {})),
    };
    currentChar.snapshots.unshift(snap);
    if (currentChar.snapshots.length > 20) currentChar.snapshots.pop();
    snapshotNameInput.value = '';
    renderSnapshots();
    onChange();
    onToast(`Versão "${label}" salva!`, 'success');
  });

  function bindCharacter(char) {
    currentChar = ensureSessionDefaults(char);
    rollHistory = [];
    renderLastRoll(null);
    renderRollHistory();
    renderMacros();
    renderBars();
    renderConditions();
    renderCounters();
    sessionNotesInput.value = currentChar.session.notes || '';
    renderSnapshots();
  }

  function rollFromField(expr, label) {
    if (!isOpen()) toggle(true);
    setTab('dice');
    return performRoll(expr, label);
  }

  return {
    bindCharacter,
    toggle,
    isOpen,
    setTab,
    rollFromField,
    renderBars,
    renderConditions,
    renderCounters,
    renderSnapshots,
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
