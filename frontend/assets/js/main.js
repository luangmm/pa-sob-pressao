/**
 * Ponto de entrada principal do frontend PA Sob Pressão.
 * Coordena o layout global, cabeçalho, alertas, modal de URL da API, roteamento e
 * renderização seletiva por escopo (evitando perda de foco ou recriação desnecessária do DOM).
 */

import { getApiBaseUrl, setApiBaseUrl, DEFAULT_API_BASE_URL } from './config.js';
import { getState, subscribe, clearAlert, setAlert } from './state.js';
import { subscribePlayback } from './playback.js';
import { ROUTES, navigateTo, initRouter } from './router.js';
import { initializeBackendConnection } from './simulation.js';
import { escapeHtml } from './utils.js';

import { renderDashboardPage } from './pages/dashboard.js';
import { renderScenariosPage, updateScenariosDraftIndicators } from './pages/scenarios.js';
import { renderPatientsPage, updateReturnedPatientsTableOnly } from './pages/patients.js';
import { renderQueuePage } from './pages/queue.js';
import { renderComparisonPage } from './pages/comparison.js';
import { renderReportsPage, updateReportsTablesOnly } from './pages/reports.js';
import { renderFundamentalsPage } from './pages/fundamentals.js';

const PAGE_RENDERERS = {
  dashboard: renderDashboardPage,
  scenarios: renderScenariosPage,
  patients: renderPatientsPage,
  queue: renderQueuePage,
  comparison: renderComparisonPage,
  reports: renderReportsPage,
  fundamentals: renderFundamentalsPage,
};

let lastRenderedRoute = null;

function updateShellChrome(state) {
  // 1. Atualizar navegação ativa (sidebar desktop + barra inferior mobile)
  document.querySelectorAll('[data-nav-route]').forEach((btn) => {
    const route = btn.getAttribute('data-nav-route');
    btn.classList.toggle('active', route === state.currentRoute);
  });

  // 2. Atualizar badges de contagem na navegação
  const navEventsBadge = document.getElementById('nav-badge-events');
  if (navEventsBadge) {
    navEventsBadge.textContent = String((state.draftEvents || []).length);
  }

  const navQueueBadge = document.getElementById('nav-badge-queue');
  if (navQueueBadge) {
    const totalEvents = state.lastSimulationResult?.event_history?.length ?? 0;
    navQueueBadge.textContent = totalEvents > 0 ? `${totalEvents}` : '—';
  }

  // 3. Atualizar título e subtítulo do cabeçalho
  const routeMeta = ROUTES[state.currentRoute] || ROUTES.dashboard;
  const headerTitle = document.getElementById('header-page-title');
  const headerSubtitle = document.getElementById('header-page-subtitle');
  if (headerTitle) headerTitle.textContent = routeMeta.title;
  if (headerSubtitle) headerSubtitle.textContent = routeMeta.subtitle;

  // 4. Atualizar status de conexão com a API
  const apiStatusPill = document.getElementById('api-status-pill');
  const apiStatusText = document.getElementById('api-status-text');
  if (apiStatusPill && apiStatusText) {
    apiStatusPill.classList.remove('online', 'offline');
    if (state.apiChecking) {
      apiStatusText.textContent = 'Verificando...';
    } else if (state.apiOnline) {
      apiStatusPill.classList.add('online');
      apiStatusText.textContent = `API Online (v${state.apiVersion || '1.0.0'})`;
    } else {
      apiStatusPill.classList.add('offline');
      apiStatusText.textContent = 'Modo Local / Exemplos';
    }
  }

  // 5. Atualizar aviso acadêmico no rodapé da sidebar
  const academicNoticeEl = document.getElementById('sidebar-academic-notice');
  if (academicNoticeEl && state.apiConfig?.academic_notice) {
    academicNoticeEl.textContent = state.apiConfig.academic_notice;
  }

  // 6. Renderizar banner de alerta global (sem recriar a página ativa)
  const alertHost = document.getElementById('global-alert-container');
  if (alertHost) {
    if (!state.bannerAlert) {
      alertHost.innerHTML = '';
    } else {
      const { type = 'info', title = '', message = '', issues = [] } = state.bannerAlert;
      const issuesHtml =
        Array.isArray(issues) && issues.length > 0
          ? `<ul class="alert-issues-list">
              ${issues
                .map(
                  (iss) =>
                    `<li><strong>${escapeHtml((iss.location || []).join('.'))}:</strong> ${escapeHtml(iss.message)}</li>`
                )
                .join('')}
            </ul>`
          : '';

      alertHost.innerHTML = `
        <div class="alert-banner ${escapeHtml(type)}" role="alert">
          <div>
            ${title ? `<strong class="alert-title">${escapeHtml(title)}</strong>` : ''}
            <div>${escapeHtml(message)}</div>
            ${issuesHtml}
          </div>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-close-alert" aria-label="Fechar alerta">✕</button>
        </div>
      `;
      alertHost.querySelector('#btn-close-alert')?.addEventListener('click', () => {
        clearAlert();
      });
    }
  }

  // 7. Exibir feedback discreto de carregamento e bloquear botões de execução concorrentes
  const loadingBar = document.getElementById('global-loading-bar');
  const loadingText = document.getElementById('global-loading-text');
  if (loadingBar && loadingText) {
    if (state.isLoading) {
      loadingText.textContent = state.loadingMessage || 'Processando resultados...';
      loadingBar.classList.remove('hidden');
    } else {
      loadingBar.classList.add('hidden');
    }
  }

  const executionControlSelectors = [
    '#btn-dash-run-now',
    '#btn-dash-sync-run',
    '#btn-scen-run',
    '#btn-scen-compare',
    '#btn-scen-sync-run',
    '#btn-scen-load-official',
    '#btn-scen-reset-defaults',
    '[data-select-scenario]',
    '[data-select-strategy]',
    '#input-num-doctors',
    '#input-alpha',
    '.input-base-priority',
    '.input-wait-limit',
    '#btn-pat-execute',
    '#btn-pat-reload-scenario',
    '#btn-pat-clear-events',
    '[data-remove-event]',
    '#pat-input-id',
    '#pat-input-risk',
    '#pat-input-time',
    '#pat-input-duration',
    '#res-input-type',
    '#res-input-id',
    '#res-input-time',
    '#form-add-patient button[type="submit"]',
    '#form-add-resource-event button[type="submit"]',
    '#btn-queue-run',
    '#btn-queue-sync-run',
    '#btn-cmp-run',
    '#btn-cmp-rerun',
    '#btn-cmp-sync-run',
    '#btn-rep-run',
    '#btn-rep-load-crise',
    '#btn-queue-load-crise',
    '[data-restore-run]',
    '[data-load-example]',
    '[data-cmp-example]',
    '#btn-check-health',
    '#btn-open-api-modal',
    '#form-api-config button[type="submit"]',
  ];
  document.querySelectorAll(executionControlSelectors.join(',')).forEach((el) => {
    el.disabled = Boolean(state.isLoading);
  });
}

function handleStateUpdate(state, meta = { scope: 'full' }) {
  updateShellChrome(state);

  const pageContainer = document.getElementById('page-view-container');
  if (!pageContainer) return;

  const scope = meta?.scope || 'full';

  // Escopo 'shell': atualiza apenas o cabeçalho/alerta/status sem tocar na página ativa
  if (scope === 'shell' && lastRenderedRoute === state.currentRoute) {
    return;
  }

  // Escopo 'filter-patients': atualiza apenas o tbody da busca de pacientes sem perder foco no input
  if (scope === 'filter-patients' && state.currentRoute === 'patients' && lastRenderedRoute === 'patients') {
    updateReturnedPatientsTableOnly(pageContainer);
    return;
  }

  // Escopo 'filter-reports': atualiza apenas as tabelas de relatórios sem perder foco no input
  if (scope === 'filter-reports' && state.currentRoute === 'reports' && lastRenderedRoute === 'reports') {
    updateReportsTablesOnly(pageContainer);
    return;
  }

  // Escopo 'draft-config': atualiza apenas os rótulos de resumo sem recriar os campos de input em edição
  if (scope === 'draft-config' && state.currentRoute === 'scenarios' && lastRenderedRoute === 'scenarios') {
    updateScenariosDraftIndicators(pageContainer);
    return;
  }

  // Renderização completa da página ativa
  const renderer = PAGE_RENDERERS[state.currentRoute] || renderDashboardPage;
  lastRenderedRoute = state.currentRoute;
  renderer(pageContainer);
  // A navegação pode criar novos controles durante uma requisição em curso.
  updateShellChrome(state);
}

function setupGlobalEvents() {
  // Navegação na sidebar desktop e bottom-nav mobile
  document.querySelectorAll('[data-nav-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav-route');
      navigateTo(target);
      document.getElementById('app-sidebar')?.classList.remove('open');
    });
  });

  // Menu mobile
  document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
    document.getElementById('app-sidebar')?.classList.toggle('open');
  });

  // Botão Testar Conexão API
  document.getElementById('btn-check-health')?.addEventListener('click', async () => {
    if (getState().isLoading) return;
    const ok = await initializeBackendConnection({ loadScenarioIfEmpty: false });
    if (ok) {
      setAlert({
        type: 'success',
        title: 'Conexão estabelecida com o backend FastAPI',
        message: `Servidor ativo em ${getApiBaseUrl()} (/health OK).`,
      });
    } else {
      setAlert({
        type: 'warning',
        title: 'Servidor FastAPI não detectado',
        message: `Não foi possível alcançar ${getApiBaseUrl()}. Você pode iniciar o backend na porta 8000 ou explorar os resultados usando os exemplos oficiais incluídos.`,
      });
    }
  });

  // Modal de configuração da URL da API
  const modal = document.getElementById('api-config-modal');
  const urlInput = document.getElementById('input-api-base-url');

  document.getElementById('btn-open-api-modal')?.addEventListener('click', () => {
    if (urlInput) urlInput.value = getApiBaseUrl();
    modal?.classList.remove('hidden');
  });

  document.getElementById('btn-close-api-modal')?.addEventListener('click', () => {
    modal?.classList.add('hidden');
  });

  document.getElementById('btn-reset-api-url')?.addEventListener('click', () => {
    if (urlInput) urlInput.value = DEFAULT_API_BASE_URL;
  });

  document.getElementById('form-api-config')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawVal = (urlInput?.value || '').trim();
    if (!/^https?:\/\/.+/i.test(rawVal)) {
      setAlert({
        type: 'error',
        title: 'URL inválida',
        message: 'Informe um endereço iniciando com http:// ou https:// (ex.: http://127.0.0.1:8000).',
      });
      return;
    }
    let newUrl;
    try {
      newUrl = setApiBaseUrl(rawVal);
    } catch (error) {
      setAlert({
        type: 'error',
        title: 'URL invalida',
        message: error instanceof Error ? error.message : 'Informe uma URL HTTP ou HTTPS valida.',
      });
      return;
    }
    modal?.classList.add('hidden');
    const ok = await initializeBackendConnection({ loadScenarioIfEmpty: false });
    setAlert({
      type: ok ? 'success' : 'warning',
      title: `Endereço da API atualizado para ${newUrl}`,
      message: ok
        ? 'Conexão verificada com sucesso.'
        : 'Endereço salvo, porém o servidor não respondeu neste momento.',
    });
  });
}

async function bootstrap() {
  setupGlobalEvents();
  initRouter();

  subscribe((state, meta) => {
    handleStateUpdate(state, meta);
  });

  subscribePlayback(() => {
    if (getState().currentRoute === 'queue') {
      const pageContainer = document.getElementById('page-view-container');
      if (pageContainer) renderQueuePage(pageContainer);
    }
  });

  handleStateUpdate(getState(), { scope: 'full' });
  await initializeBackendConnection({ loadScenarioIfEmpty: true });
}

document.addEventListener('DOMContentLoaded', bootstrap);
