const TUTORIAL_SEEN_KEY = 'fichas_rpg_tutorial_seen';

const TUTORIAL_STEPS = [
  {
    icon: '🎲',
    title: 'Sua ficha, simples como papel',
    lead: 'Funciona 100% sem internet e salva automaticamente tudo o que você escreve neste dispositivo.',
    items: [
      {
        icon: '✨',
        title: 'Modelos Prontos',
        text: 'Comece na hora com fichas de Fantasia, Terror ou Sci-Fi já com fórmulas e dados.',
      },
      {
        icon: '📄',
        title: 'Importar PDF',
        text: 'Em ⋯ Mais → Modo Preparação, traga qualquer ficha em PDF (editável ou estática).',
      },
      {
        icon: '➕',
        title: 'Nova Ficha',
        text: 'Crie quantos personagens quiser e organize por campanha ou tags.',
      },
    ],
  },
  {
    icon: '📝',
    title: 'Preencha, role dados e anote',
    lead: 'Clique em qualquer ficha na tela inicial para abrir e digitar direto sobre a folha.',
    items: [
      {
        icon: '🎲',
        title: 'Dados & Notas',
        text: 'Role dados (1d20+5, 4d6kh3, Vantagem/Desvantagem), salve atalhos de ataque, controle PV/PM/Sanidade, condições e anotações.',
      },
      {
        icon: '🕒',
        title: 'Versões',
        text: 'Salve pontos da ficha (ex.: "Nível 3") para restaurar quando precisar.',
      },
      {
        icon: '🖨️',
        title: 'Imprimir',
        text: 'Imprima a folha limpa no papel ou baixe o PDF preenchido em ⋯ Mais.',
      },
    ],
  },
  {
    icon: '📦',
    title: 'Guarde na gaveta e empreste',
    lead: 'Como tudo fica salvo no navegador, faça cópias de segurança com um clique em Guardar na gaveta.',
    items: [
      {
        icon: '📄',
        title: 'Fotocópia (.html)',
        text: 'Abre e imprime em qualquer navegador sem o app — e também pode ser reimportada aqui.',
      },
      {
        icon: '🗂️',
        title: 'Arquivo Aberto (.json)',
        text: 'Cópia leve para mandar no WhatsApp/e-mail e restaurar em ⋯ Mais → Restaurar da gaveta.',
      },
      {
        icon: '🔗',
        title: 'Emprestar ficha',
        text: 'Dentro da ficha (⋯ Mais), gere um QR Code ou link offline para passar uma cópia ao mestre.',
      },
    ],
  },
  {
    icon: '🛠️',
    title: 'Ajuste campos e tema',
    lead: 'Tudo o que você precisa para adaptar qualquer sistema de RPG.',
    items: [
      {
        icon: '🛠️',
        title: 'Editor de Campos',
        text: 'Importou um PDF desalinhado? Use Consertar Campos para mover, adicionar texto, checkboxes, retratos, fórmulas (+mod(@forca)) e botões roláveis.',
      },
      {
        icon: '🎨',
        title: 'Tema visual',
        text: 'Em ⋯ Mais, escolha entre Escuro, Papel Claro, Pergaminho, Terror ou Cyberpunk.',
      },
      {
        icon: '📲',
        title: 'Instalar offline',
        text: 'Adicione à tela inicial do celular ou PC para usar mesmo sem sinal.',
      },
    ],
  },
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createTutorial() {
  const modalEl = document.getElementById('modal-tutorial');
  const contentEl = document.getElementById('tutorial-step-content');
  const dotsEl = document.getElementById('tutorial-dots');
  const btnPrev = document.getElementById('tutorial-btn-prev');
  const btnNext = document.getElementById('tutorial-btn-next');
  const btnClose = document.getElementById('tutorial-btn-close');

  let currentStep = 0;

  function hasSeen() {
    try {
      return localStorage.getItem(TUTORIAL_SEEN_KEY) === '1';
    } catch {
      return false;
    }
  }

  function markSeen() {
    try {
      localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }

  function renderStep() {
    const step = TUTORIAL_STEPS[currentStep];
    const total = TUTORIAL_STEPS.length;

    contentEl.innerHTML = `
      <div class="tutorial-hero">
        <div class="tutorial-icon" aria-hidden="true">${step.icon}</div>
        <div>
          <div class="tutorial-kicker">Passo ${currentStep + 1} de ${total}</div>
          <h3>${escapeHtml(step.title)}</h3>
        </div>
      </div>
      <p class="tutorial-lead">${escapeHtml(step.lead)}</p>
      <div class="tutorial-list">
        ${step.items
          .map(
            (item) => `
          <div class="tutorial-item">
            <span class="tutorial-item-icon" aria-hidden="true">${item.icon}</span>
            <div>
              <strong>${escapeHtml(item.title)}</strong>
              <span>${escapeHtml(item.text)}</span>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    dotsEl.innerHTML = '';
    TUTORIAL_STEPS.forEach((s, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `tutorial-dot${idx === currentStep ? ' active' : ''}`;
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-selected', idx === currentStep ? 'true' : 'false');
      dot.setAttribute('aria-label', `Passo ${idx + 1}: ${s.title}`);
      dot.addEventListener('click', () => {
        currentStep = idx;
        renderStep();
      });
      dotsEl.appendChild(dot);
    });

    btnPrev.disabled = currentStep === 0;
    btnNext.textContent = currentStep === total - 1 ? 'Entendi, começar!' : 'Próximo →';
  }

  function open(stepIndex = 0) {
    if (!modalEl) return;
    currentStep = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Number(stepIndex) || 0));
    renderStep();
    modalEl.classList.remove('hidden');
    setTimeout(() => btnNext?.focus(), 30);
  }

  function close() {
    if (!modalEl) return;
    markSeen();
    modalEl.classList.add('hidden');
  }

  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      if (currentStep > 0) {
        currentStep -= 1;
        renderStep();
      }
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', () => {
      if (currentStep < TUTORIAL_STEPS.length - 1) {
        currentStep += 1;
        renderStep();
      } else {
        close();
      }
    });
  }

  if (btnClose) {
    btnClose.addEventListener('click', close);
  }

  if (modalEl) {
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) close();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (!modalEl || modalEl.classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      close();
    } else if (e.key === 'ArrowRight' && currentStep < TUTORIAL_STEPS.length - 1) {
      e.preventDefault();
      currentStep += 1;
      renderStep();
    } else if (e.key === 'ArrowLeft' && currentStep > 0) {
      e.preventDefault();
      currentStep -= 1;
      renderStep();
    }
  });

  return { open, close, hasSeen, markSeen };
}
