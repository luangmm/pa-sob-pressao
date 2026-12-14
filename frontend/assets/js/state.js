/**
 * Gerenciador de estado centralizado do aplicativo (Pub/Sub) com escopo de atualização
 * para evitar re-renderizações desnecessárias e preservar foco/cursor em campos interativos.
 * Também rastreia os metadados de origem dos resultados para diferenciar o rascunho atual
 * da última simulação executada.
 */

import { DEFAULT_CONFIG_FALLBACK, SCENARIO_CATALOG_FALLBACK } from './config.js';

export function computeDraftSignature(strategy, config, events) {
  try {
    return JSON.stringify({
      strategy: strategy || 'PRIORIDADE',
      config: {
        number_of_doctors: Number(config?.number_of_doctors),
        alpha: Number(config?.alpha),
        base_priorities: config?.base_priorities,
        wait_limits: config?.wait_limits,
      },
      events: (events || []).map((e) => ({
        timestamp: e.timestamp,
        type: e.type,
        patient_id: e.patient_id ?? null,
        risk: e.risk ?? null,
        duration: e.duration ?? null,
        resource_id: e.resource_id ?? null,
      })),
    });
  } catch {
    return String(Date.now());
  }
}

const initialState = {
  currentRoute: 'dashboard',
  apiOnline: false,
  apiVersion: '1.0.0',
  apiChecking: false,
  isLoading: false,
  loadingMessage: '',
  bannerAlert: null, // { type: 'error'|'warning'|'info'|'success', title, message, issues: [] }

  // Dados carregados de GET /api/v1/config e GET /api/v1/scenarios
  apiConfig: structuredClone(DEFAULT_CONFIG_FALLBACK),
  scenariosList: structuredClone(SCENARIO_CATALOG_FALLBACK),

  // Estado de preparação da simulação (rascunho editável)
  activeScenarioName: 'crise',
  activeScenarioDescription:
    '20 chegadas simultâneas (2 vermelhos, 6 amarelos, 12 verdes); um médico indisponível por 40 minutos.',
  draftStrategy: 'PRIORIDADE',
  draftConfig: structuredClone(DEFAULT_CONFIG_FALLBACK.defaults),
  draftEvents: [],
  draftModifiedManually: false,

  // Última simulação executada e seus metadados reais de origem
  lastSimulationResult: null,
  lastSimulationSource: null, // 'API' | 'EXEMPLO_OFICIAL'
  lastSimulationMeta: null, // { scenarioName, strategy, doctors, alpha, eventCount, sourceLabel, executedAt, signature }

  // Última comparação executada e seus metadados reais de origem
  lastComparisonResult: null,
  lastComparisonSource: null, // 'API' | 'EXEMPLO_OFICIAL'
  lastComparisonMeta: null, // { scenarioName, doctors, alpha, eventCount, sourceLabel, executedAt, signature }

  // Histórico de execuções realizadas na sessão para consulta em Relatórios
  sessionRuns: [],

  // Filtros de interface nas páginas
  patientsSearchQuery: '',
  patientsRiskFilter: 'TODOS',
  patientsStatusFilter: 'TODOS',
  reportsRiskFilter: 'TODOS',
  reportsEventTypeFilter: 'TODOS',
  reportsSearchQuery: '',
};

let state = structuredClone(initialState);
const listeners = new Set();
let draftRevision = 0;
export function getDraftRevision() { return draftRevision; }

export function getState() {
  return state;
}

/**
 * Atualiza o estado global e notifica os ouvintes informando o escopo (`scope`) da mudança:
 * - 'full': re-renderiza o shell e a página ativa
 * - 'shell': atualiza apenas cabeçalho, status da API, alerta global e badges de navegação
 * - 'filter-patients': atualiza apenas a tabela de pacientes retornados sem recriar os inputs de filtro
 * - 'filter-reports': atualiza apenas as tabelas de relatórios sem recriar os inputs de filtro
 * - 'draft-config': atualiza apenas indicadores de resumo sem destruir campos de formulário em edição
 */
export function setState(updater, { silent = false, scope = 'full' } = {}) {
  const prevRoute = state.currentRoute;
  const nextPartial = typeof updater === 'function' ? updater(state) : updater;
  if (['draftConfig', 'draftEvents', 'draftStrategy'].some((key) =>
    Object.prototype.hasOwnProperty.call(nextPartial || {}, key))) draftRevision += 1;
  state = {
    ...state,
    ...nextPartial,
  };
  const effectiveScope = state.currentRoute !== prevRoute ? 'full' : scope;
  if (!silent) {
    notifyListeners({ scope: effectiveScope, changedKeys: Object.keys(nextPartial || {}) });
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyListeners(meta = { scope: 'full', changedKeys: [] }) {
  for (const listener of listeners) {
    try {
      listener(state, meta);
    } catch (err) {
      console.error('Erro em listener de estado:', err);
    }
  }
}

export function setAlert(alertObj) {
  setState({ bannerAlert: alertObj }, { scope: 'shell' });
}

export function clearAlert() {
  if (state.bannerAlert !== null) {
    setState({ bannerAlert: null }, { scope: 'shell' });
  }
}

/**
 * Verifica se a configuração/eventos atualmente em edição diferem da última simulação exibida.
 */
export function isDraftOutOfSyncWithSimulation(currentState = state) {
  if (!currentState.lastSimulationResult || !currentState.lastSimulationMeta) return false;
  const currentSig = computeDraftSignature(
    currentState.draftStrategy,
    currentState.draftConfig,
    currentState.draftEvents
  );
  return currentSig !== currentState.lastSimulationMeta.signature;
}

/**
 * Verifica se a configuração/eventos atualmente em edição diferem da última comparação exibida.
 */
export function isDraftOutOfSyncWithComparison(currentState = state) {
  if (!currentState.lastComparisonResult || !currentState.lastComparisonMeta) return false;
  const currentSig = computeDraftSignature(
    'COMPARE',
    currentState.draftConfig,
    currentState.draftEvents
  );
  return currentSig !== currentState.lastComparisonMeta.signature;
}

export function recordSessionRun(result, metaInfo) {
  if (!result || !result.metrics) return;
  const entry = {
    id: `RUN_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    executedAt:
      metaInfo?.executedAt ||
      new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    scenario: metaInfo?.scenarioName || state.activeScenarioName || 'personalizado',
    strategy: result.strategy,
    source: metaInfo?.sourceLabel || 'API',
    doctors: result.config?.number_of_doctors ?? 2,
    alpha: result.config?.alpha ?? 1.0,
    eventCount: metaInfo?.eventCount ?? 0,
    received: result.metrics.total_received,
    treated: result.metrics.total_treated,
    waiting: result.metrics.total_waiting,
    averageWait: result.metrics.average_wait_minutes,
    maxWait: result.metrics.max_wait_minutes,
    exceededCount: result.metrics.exceeded_wait_count,
    exceededPercentage: result.metrics.exceeded_wait_percentage,
    finalTimestamp: result.final_timestamp,
    completed: result.completed,
    metaSnapshot: structuredClone(metaInfo || {}),
    rawResult: structuredClone(result),
  };
  setState(
    (prev) => ({
      sessionRuns: [entry, ...prev.sessionRuns].slice(0, 25),
    }),
    { silent: true }
  );
}
