/**
 * Preparação, validação rigorosa e coordenação das chamadas de simulação e comparação
 * conforme API_CONTRACT.md (versão 1.0.0).
 *
 * Regras de integridade aplicadas:
 * - Não substitui silenciosamente entradas inválidas por valores padrão que alterem a simulação.
 * - Reinicia a reprodução temporal sempre que uma nova simulação ou exemplo é carregado.
 * - Registra metadados exatos de origem (cenário, estratégia, médicos, alpha, fonte) em cada resultado.
 */

import {
  fetchHealth,
  fetchApiConfig,
  fetchScenariosList,
  fetchScenarioByName,
  postSimulation,
  postComparison,
  loadOfficialExampleJson,
} from './api.js';
import {
  getState,
  getDraftRevision,
  setState,
  setAlert,
  clearAlert,
  recordSessionRun,
  computeDraftSignature,
} from './state.js';
import { resetPlayback } from './playback.js';
import { isValidTimestamp, generateDoctorIds } from './utils.js';

const RISKS_ORDER = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];
const ALLOWED_INPUT_TYPES = ['CHEGADA_PACIENTE', 'RECURSO_INDISPONIVEL', 'RECURSO_DISPONIVEL'];

let activeRequestToken = 0;

function beginRequestToken() {
  activeRequestToken += 1;
  return activeRequestToken;
}

function isLatestRequestToken(token) {
  return token === activeRequestToken;
}

/**
 * Formata os eventos de entrada para o formato estrito do contrato 1.0.0,
 * preservando os valores originais informados pelo usuário para validação.
 */
export function sanitizeInputEvents(events) {
  if (!Array.isArray(events)) return [];
  return events.map((ev) => {
    const type = String(ev?.type || '').trim();
    const timestamp = String(ev?.timestamp ?? '').trim();
    if (type === 'CHEGADA_PACIENTE') {
      const rawDuration = ev?.duration;
      const parsedDuration =
        typeof rawDuration === 'number'
          ? rawDuration
          : rawDuration !== null && rawDuration !== undefined && String(rawDuration).trim() !== ''
            ? Number(rawDuration)
            : NaN;
      return {
        timestamp,
        type,
        patient_id: typeof ev?.patient_id === 'string' ? ev.patient_id.trim() : '',
        risk: String(ev?.risk ?? '').trim(),
        duration: parsedDuration,
      };
    }
    return {
      timestamp,
      type,
      resource_id: typeof ev?.resource_id === 'string' ? ev.resource_id.trim() : '',
    };
  });
}

/**
 * Prepara o objeto config preservando valores numéricos reais para validação rigorosa.
 */
export function sanitizeConfig(config) {
  const rawDoctors = config?.number_of_doctors;
  const doctors =
    typeof rawDoctors === 'number'
      ? rawDoctors
      : rawDoctors !== null && rawDoctors !== undefined && String(rawDoctors).trim() !== ''
        ? Number(rawDoctors)
        : NaN;

  const rawAlpha = config?.alpha;
  const alpha =
    typeof rawAlpha === 'number'
      ? rawAlpha
      : rawAlpha !== null && rawAlpha !== undefined && String(rawAlpha).trim() !== ''
        ? Number(rawAlpha)
        : NaN;

  const basePriorities = {};
  const waitLimits = {};

  for (const risk of RISKS_ORDER) {
    const rawBase = config?.base_priorities?.[risk];
    basePriorities[risk] =
      rawBase !== null && rawBase !== undefined && String(rawBase).trim() !== ''
        ? Number(rawBase)
        : NaN;

    const rawLimit = config?.wait_limits?.[risk];
    waitLimits[risk] =
      rawLimit !== null && rawLimit !== undefined && String(rawLimit).trim() !== ''
        ? Number(rawLimit)
        : NaN;
  }

  return {
    number_of_doctors: doctors,
    alpha,
    base_priorities: basePriorities,
    wait_limits: waitLimits,
  };
}

/**
 * Valida localmente os dados antes de enviar ao backend, sem mascarar campos inválidos.
 */
export function validateSimulationInput(config, events) {
  const issues = [];
  if (
    !Number.isInteger(config.number_of_doctors) ||
    config.number_of_doctors < 1 ||
    config.number_of_doctors > 100
  ) {
    issues.push('A quantidade de médicos deve ser um número inteiro entre 1 e 100.');
  }
  if (!Number.isFinite(config.alpha) || config.alpha < 0) {
    issues.push('O parâmetro alpha deve ser um número finito maior ou igual a 0.');
  }

  const baseValues = RISKS_ORDER.map((r) => config.base_priorities?.[r]);
  if (baseValues.some((v) => !Number.isFinite(v) || v < 0)) {
    issues.push('Todas as 5 prioridades-base devem ser números válidos maiores ou iguais a 0.');
  } else {
    for (let i = 0; i < baseValues.length - 1; i += 1) {
      if (baseValues[i] < baseValues[i + 1]) {
        issues.push('As prioridades-base devem ser não crescentes de VERMELHO até AZUL.');
        break;
      }
    }
  }

  const limitValues = RISKS_ORDER.map((r) => config.wait_limits?.[r]);
  if (limitValues.some((v) => !Number.isFinite(v) || v < 0)) {
    issues.push('Todos os 5 limites de espera devem ser números válidos maiores ou iguais a 0.');
  }

  if (!Array.isArray(events)) {
    issues.push('A lista de eventos é inválida.');
    return issues;
  }

  if (events.length > 10000) {
    issues.push('O limite máximo permitido pelo contrato é de 10.000 eventos por execução.');
  }

  const validDoctorIds = new Set(
    Number.isInteger(config.number_of_doctors) && config.number_of_doctors >= 1
      ? generateDoctorIds(config.number_of_doctors)
      : []
  );
  const seenPatients = new Set();

  events.forEach((ev, idx) => {
    const pos = `Evento #${idx + 1}`;
    if (!ALLOWED_INPUT_TYPES.includes(ev.type)) {
      issues.push(
        `${pos}: tipo de evento "${ev.type || 'vazio'}" não permitido na entrada (use apenas CHEGADA_PACIENTE, RECURSO_INDISPONIVEL ou RECURSO_DISPONIVEL).`
      );
      return;
    }
    if (!isValidTimestamp(ev.timestamp)) {
      issues.push(
        `${pos}: horário "${ev.timestamp || 'vazio'}" inválido. Use o formato HH:MM (ex.: 08:00 ou 24:15).`
      );
    }
    if (ev.type === 'CHEGADA_PACIENTE') {
      if (!ev.patient_id || !ev.patient_id.trim()) {
        issues.push(`${pos}: chegada de paciente exige um identificador (patient_id) não vazio.`);
      } else if (ev.patient_id.length > 100) {
        issues.push(`${pos}: identificador "${ev.patient_id}" excede o limite de 100 caracteres.`);
      } else if (seenPatients.has(ev.patient_id)) {
        issues.push(
          `${pos}: paciente duplicado "${ev.patient_id}". Cada chegada deve ter um ID único na execução.`
        );
      } else {
        seenPatients.add(ev.patient_id);
      }
      if (!RISKS_ORDER.includes(ev.risk)) {
        issues.push(`${pos}: classificação de risco "${ev.risk || 'vazia'}" inválida.`);
      }
      if (!Number.isInteger(ev.duration) || ev.duration <= 0) {
        issues.push(
          `${pos}: duração do atendimento deve ser um número inteiro positivo maior que zero.`
        );
      }
    } else if (ev.type === 'RECURSO_INDISPONIVEL' || ev.type === 'RECURSO_DISPONIVEL') {
      if (!ev.resource_id) {
        issues.push(`${pos}: evento de recurso exige informar o identificador do médico.`);
      } else if (validDoctorIds.size > 0 && !validDoctorIds.has(ev.resource_id)) {
        issues.push(
          `${pos}: o médico "${ev.resource_id}" não existe para a configuração de ${config.number_of_doctors} médico(s) (válidos: MEDICO_01 até MEDICO_${String(config.number_of_doctors).padStart(2, '0')}).`
        );
      }
    }
  });

  return issues;
}

/**
 * Inicializa conexão com o backend (/health, /api/v1/config, /api/v1/scenarios)
 * ou carrega o cenário inicial a partir dos exemplos reais caso o backend esteja desligado.
 */
export async function initializeBackendConnection({ loadScenarioIfEmpty = true } = {}) {
  if (getState().isLoading) return false;
  const initToken = beginRequestToken();
  const initialRevision = getDraftRevision();
  setState({ apiChecking: true }, { scope: 'shell' });
  try {
    const [health, apiConfig, scenariosList] = await Promise.all([
      fetchHealth(),
      fetchApiConfig(),
      fetchScenariosList(),
    ]);
    if (!isLatestRequestToken(initToken)) {
      setState({ apiChecking: false }, { scope: 'shell' });
      return false;
    }

    const current = getState();
    const shouldInitDraft = loadScenarioIfEmpty && !current.draftModifiedManually && current.draftEvents.length === 0 && getDraftRevision() === initialRevision;

    setState(
      {
        apiOnline: health?.status === 'ok',
        apiVersion: health?.version || apiConfig?.api_version || '1.0.0',
        apiConfig: apiConfig || current.apiConfig,
        scenariosList:
          Array.isArray(scenariosList) && scenariosList.length
            ? scenariosList
            : current.scenariosList,
        apiChecking: false,
      },
      { scope: 'shell' }
    );

    if (shouldInitDraft) {
      await loadScenarioIntoDraft(current.activeScenarioName || 'crise', { silentSuccess: true, expectedRevision: initialRevision });
    }
    return true;
  } catch {
    if (!isLatestRequestToken(initToken)) {
      setState({ apiChecking: false }, { scope: 'shell' });
      return false;
    }
    const current = getState();
    setState(
      {
        apiOnline: false,
        apiChecking: false,
      },
      { scope: 'shell' }
    );

    if (loadScenarioIfEmpty && !current.draftModifiedManually && current.draftEvents.length === 0 && getDraftRevision() === initialRevision) {
      await _applyOfficialExample(current.activeScenarioName || 'crise', {
        onlyDraft: true,
        token: initToken,
        expectedRevision: initialRevision,
      });
    }
    return false;
  }
}

/**
 * Carrega um cenário da API (GET /api/v1/scenarios/{nome}) para o rascunho editável.
 */
export async function loadScenarioIntoDraft(scenarioName, { silentSuccess = false, expectedRevision = getDraftRevision() } = {}) {
  if (getState().isLoading) return false;
  const token = beginRequestToken();
  const normalized = String(scenarioName || 'crise').trim().toLowerCase();
  setState(
    { isLoading: true, loadingMessage: `Carregando cenário ${normalized.toUpperCase()}...` },
    { scope: 'shell' }
  );

  try {
    const scenarioData = await fetchScenarioByName(normalized);
    if (!isLatestRequestToken(token)) return false;
    if (getDraftRevision() !== expectedRevision) return false;
    const baseDefaults = getState().apiConfig.defaults;
    const mergedConfig = {
      ...structuredClone(baseDefaults),
      ...structuredClone(scenarioData.config || {}),
      base_priorities: {
        ...structuredClone(baseDefaults.base_priorities),
        ...(scenarioData.config?.base_priorities || {}),
      },
      wait_limits: {
        ...structuredClone(baseDefaults.wait_limits),
        ...(scenarioData.config?.wait_limits || {}),
      },
    };

    setState({
      apiOnline: true,
      isLoading: false,
      loadingMessage: '',
      activeScenarioName: scenarioData.name || normalized,
      activeScenarioDescription: scenarioData.description || '',
      draftStrategy: scenarioData.strategy || 'PRIORIDADE',
      draftConfig: mergedConfig,
      draftEvents: sanitizeInputEvents(scenarioData.events || []),
      draftModifiedManually: false,
    });

    if (!silentSuccess) {
      setAlert({
        type: 'info',
        title: `Cenário ${normalized.toUpperCase()} carregado na configuração`,
        message: `${(scenarioData.events || []).length} eventos carregados. Clique em "Iniciar Simulação" para calcular os novos resultados.`,
      });
    }
  } catch (err) {
    setState({ isLoading: false, loadingMessage: '' }, { scope: 'shell' });
    if (!isLatestRequestToken(token)) return false;
    if (err.isOffline) {
      setState({ apiOnline: false }, { scope: 'shell' });
      const applied = await _applyOfficialExample(normalized, { onlyDraft: true, token, expectedRevision });
      if (applied && !silentSuccess) {
        setAlert({
          type: 'warning',
          title: `Cenário ${normalized.toUpperCase()} carregado localmente`,
          message:
            'O servidor FastAPI na porta 8000 não respondeu. Os eventos do cenário foram carregados do pacote local de exemplos para edição ou inspeção.',
        });
      }
    } else {
      setAlert({
        type: 'error',
        title: `Erro ao carregar cenário (${err.code || 'HTTP'})`,
        message: err.message,
        issues: err.issues,
      });
    }
  } finally {
    if (isLatestRequestToken(token)) setState({ isLoading: false, loadingMessage: '' }, { scope: 'shell' });
  }
}

/**
 * Carrega os dados reais exportados pelo backend em docs/examples/ (incluídos em assets/examples/).
 */
export async function loadScenarioFromOfficialExamples(
  scenarioName = 'crise',
  { onlyDraft = false } = {}
) {
  if (getState().isLoading) return false;
  const token = beginRequestToken();
  const expectedRevision = getDraftRevision();
  const normalized = ['normal', 'sobrecarga', 'crise', 'minimal'].includes(scenarioName)
    ? scenarioName
    : 'crise';
  setState(
    { isLoading: true, loadingMessage: `Carregando exemplo local (${normalized.toUpperCase()})...` },
    { scope: 'shell' }
  );
  try {
    return await _applyOfficialExample(normalized, { onlyDraft, token, expectedRevision });
  } finally {
    if (isLatestRequestToken(token)) {
      setState({ isLoading: false, loadingMessage: '' }, { scope: 'shell' });
    }
  }
}

async function _applyOfficialExample(
  scenarioName = 'crise',
  { onlyDraft = false, token = null, expectedRevision = getDraftRevision() } = {}
) {
  const normalized = ['normal', 'sobrecarga', 'crise', 'minimal'].includes(scenarioName)
    ? scenarioName
    : 'crise';

  try {
    const reqData = await loadOfficialExampleJson(`${normalized}_request.json`);
    if ((token !== null && !isLatestRequestToken(token)) || getDraftRevision() !== expectedRevision) return false;
    const baseDefaults = getState().apiConfig.defaults;
    const scenarioMeta = getState().scenariosList.find((s) => s.name === normalized);

    const mergedConfig = {
      ...structuredClone(baseDefaults),
      ...(reqData.config || {}),
      base_priorities: {
        ...structuredClone(baseDefaults.base_priorities),
        ...(reqData.config?.base_priorities || {}),
      },
      wait_limits: {
        ...structuredClone(baseDefaults.wait_limits),
        ...(reqData.config?.wait_limits || {}),
      },
    };

    const cleanEvents = sanitizeInputEvents(reqData.events || []);
    const strategy = reqData.strategy || 'PRIORIDADE';

    const nextState = {
      activeScenarioName: normalized,
      activeScenarioDescription:
        scenarioMeta?.description || 'Cenário oficial do pacote docs/examples/ do backend.',
      draftStrategy: strategy,
      draftConfig: mergedConfig,
      draftEvents: cleanEvents,
      draftModifiedManually: false,
    };

    if (!onlyDraft) {
      const resData = await loadOfficialExampleJson(`${normalized}_response.json`);
      if ((token !== null && !isLatestRequestToken(token)) || getDraftRevision() !== expectedRevision) return false;
      const nowTime = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const simMeta = {
        scenarioName: normalized,
        strategy: resData.strategy || strategy,
        doctors: resData.config?.number_of_doctors ?? mergedConfig.number_of_doctors,
        alpha: resData.config?.alpha ?? mergedConfig.alpha,
        eventCount: cleanEvents.length,
        sourceLabel: 'Exemplo Oficial (docs/examples)',
        executedAt: nowTime,
        signature: computeDraftSignature(resData.strategy || strategy, mergedConfig, cleanEvents),
      };


      nextState.lastSimulationResult = resData;
      nextState.lastSimulationSource = 'EXEMPLO_OFICIAL';
      nextState.lastSimulationMeta = simMeta;

      if (normalized !== 'minimal') {
        const cmpData = await loadOfficialExampleJson(`${normalized}_compare.json`);
        if ((token !== null && !isLatestRequestToken(token)) || getDraftRevision() !== expectedRevision) return false;
        nextState.lastComparisonResult = cmpData;
        nextState.lastComparisonSource = 'EXEMPLO_OFICIAL';
        nextState.lastComparisonMeta = {
          scenarioName: normalized,
          doctors: mergedConfig.number_of_doctors,
          alpha: mergedConfig.alpha,
          eventCount: cleanEvents.length,
          sourceLabel: 'Exemplo Oficial (docs/examples)',
          executedAt: nowTime,
          signature: computeDraftSignature('COMPARE', mergedConfig, cleanEvents),
        };
      }

      resetPlayback((resData.event_history || []).length, { jumpToEnd: false });
      recordSessionRun(resData, simMeta);
    }

    setState(nextState, { scope: 'full' });
    return true;
  } catch (err) {
    setAlert({
      type: 'error',
      title: 'Falha ao carregar exemplo oficial',
      message: err.message,
    });
    return false;
  }
}

/**
 * Executa POST /api/v1/simulations usando a estratégia, configuração e eventos atuais.
 */
export async function executeSimulationOnApi({ navigateToDashboard = false } = {}) {
  if (getState().isLoading) return null;
  clearAlert();
  const current = getState();
  const cleanConfig = sanitizeConfig(current.draftConfig);
  const cleanEvents = sanitizeInputEvents(current.draftEvents);
  const strategy = current.draftStrategy || 'PRIORIDADE';

  const localIssues = validateSimulationInput(cleanConfig, cleanEvents);
  if (localIssues.length > 0) {
    setAlert({
      type: 'error',
      title: 'Verifique os dados informados antes de iniciar a simulação',
      message: 'Foram encontrados parâmetros ou eventos incompatíveis com as regras do sistema:',
      issues: localIssues.map((msg) => ({ location: ['validação'], message: msg })),
    });
    return null;
  }

  const token = beginRequestToken();
  setState(
    { isLoading: true, loadingMessage: `Executando simulação (${strategy})...` },
    { scope: 'shell' }
  );

  try {
    const result = await postSimulation({
      strategy,
      config: cleanConfig,
      events: cleanEvents,
    });
    if (!isLatestRequestToken(token)) return null;

    const scenarioLabel = current.draftModifiedManually
      ? `${current.activeScenarioName || 'cenário'} (editado)`
      : current.activeScenarioName || 'personalizado';

    const simMeta = {
      scenarioName: scenarioLabel,
      strategy: result.strategy,
      doctors: result.config?.number_of_doctors ?? cleanConfig.number_of_doctors,
      alpha: result.config?.alpha ?? cleanConfig.alpha,
      eventCount: cleanEvents.length,
      sourceLabel: 'API FastAPI',
      executedAt: new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      signature: computeDraftSignature(strategy, cleanConfig, cleanEvents),
    };

    resetPlayback((result.event_history || []).length, { jumpToEnd: false });
    recordSessionRun(result, simMeta);

    setState({
      apiOnline: true,
      isLoading: false,
      loadingMessage: '',
      lastSimulationResult: result,
      lastSimulationSource: 'API',
      lastSimulationMeta: simMeta,
      ...(navigateToDashboard ? { currentRoute: 'dashboard' } : {}),
    });

    setAlert({
      type: 'success',
      title: `Simulação concluída (${result.strategy} — ${scenarioLabel.toUpperCase()})`,
      message: `Término às ${result.final_timestamp} • Recebidos: ${result.metrics.total_received} • Atendidos: ${result.metrics.total_treated} • Aguardando: ${result.metrics.total_waiting}.`,
    });

    return result;
  } catch (err) {
    setState(
      {
        isLoading: false,
        loadingMessage: '',
        ...(err.isOffline ? { apiOnline: false } : {}),
      },
      { scope: 'shell' }
    );

    setAlert({
      type: 'error',
      title: err.isOffline
        ? 'Servidor FastAPI desligado ou inacessível'
        : `Não foi possível concluir a simulação (${err.code})`,
      message: err.message,
      issues: err.issues,
    });
    return null;
  }
}

/**
 * Executa POST /api/v1/simulations/compare enviando apenas { config, events }.
 */
export async function executeComparisonOnApi({ navigateToComparison = false } = {}) {
  if (getState().isLoading) return null;
  clearAlert();
  const current = getState();
  const cleanConfig = sanitizeConfig(current.draftConfig);
  const cleanEvents = sanitizeInputEvents(current.draftEvents);

  const localIssues = validateSimulationInput(cleanConfig, cleanEvents);
  if (localIssues.length > 0) {
    setAlert({
      type: 'error',
      title: 'Verifique os dados informados antes de comparar as estratégias',
      message: 'Corrija os itens abaixo antes de executar a comparação:',
      issues: localIssues.map((msg) => ({ location: ['validação'], message: msg })),
    });
    return null;
  }

  const token = beginRequestToken();
  setState(
    {
      isLoading: true,
      loadingMessage: 'Comparando estratégias FIFO e PRIORIDADE...',
    },
    { scope: 'shell' }
  );

  try {
    const compareResult = await postComparison({
      config: cleanConfig,
      events: cleanEvents,
    });
    if (!isLatestRequestToken(token)) return null;

    const scenarioLabel = current.draftModifiedManually
      ? `${current.activeScenarioName || 'cenário'} (editado)`
      : current.activeScenarioName || 'personalizado';

    const nowTime = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const preferredStrategy = current.draftStrategy || 'PRIORIDADE';
    const simResult =
      compareResult.results?.[preferredStrategy] || compareResult.results?.PRIORIDADE;

    if (compareResult.results?.FIFO) {
      recordSessionRun(compareResult.results.FIFO, {
        scenarioName: scenarioLabel,
        strategy: 'FIFO',
        doctors: cleanConfig.number_of_doctors,
        alpha: cleanConfig.alpha,
        eventCount: cleanEvents.length,
        sourceLabel: 'API (Comparação)',
        executedAt: nowTime,
      });
    }
    if (compareResult.results?.PRIORIDADE) {
      recordSessionRun(compareResult.results.PRIORIDADE, {
        scenarioName: scenarioLabel,
        strategy: 'PRIORIDADE',
        doctors: cleanConfig.number_of_doctors,
        alpha: cleanConfig.alpha,
        eventCount: cleanEvents.length,
        sourceLabel: 'API (Comparação)',
        executedAt: nowTime,
      });
    }

    const simMeta = simResult
      ? {
          scenarioName: scenarioLabel,
          strategy: simResult.strategy,
          doctors: simResult.config?.number_of_doctors ?? cleanConfig.number_of_doctors,
          alpha: simResult.config?.alpha ?? cleanConfig.alpha,
          eventCount: cleanEvents.length,
          sourceLabel: 'API FastAPI',
          executedAt: nowTime,
          signature: computeDraftSignature(simResult.strategy, cleanConfig, cleanEvents),
        }
      : current.lastSimulationMeta;

    if (simResult) {
      resetPlayback((simResult.event_history || []).length, { jumpToEnd: false });
    }

    setState({
      apiOnline: true,
      isLoading: false,
      loadingMessage: '',
      lastComparisonResult: compareResult,
      lastComparisonSource: 'API',
      lastComparisonMeta: {
        scenarioName: scenarioLabel,
        doctors: cleanConfig.number_of_doctors,
        alpha: cleanConfig.alpha,
        eventCount: cleanEvents.length,
        sourceLabel: 'API FastAPI',
        executedAt: nowTime,
        signature: computeDraftSignature('COMPARE', cleanConfig, cleanEvents),
      },
      lastSimulationResult: simResult || current.lastSimulationResult,
      lastSimulationSource: simResult ? 'API' : current.lastSimulationSource,
      lastSimulationMeta: simMeta,
      ...(navigateToComparison ? { currentRoute: 'comparison' } : {}),
    });

    setAlert({
      type: 'success',
      title: `Comparação FIFO × PRIORIDADE concluída (${scenarioLabel.toUpperCase()})`,
      message:
        'Ambas as estratégias foram processadas sobre os mesmos eventos e recursos médicos.',
    });

    return compareResult;
  } catch (err) {
    setState(
      {
        isLoading: false,
        loadingMessage: '',
        ...(err.isOffline ? { apiOnline: false } : {}),
      },
      { scope: 'shell' }
    );

    setAlert({
      type: 'error',
      title: err.isOffline
        ? 'Servidor FastAPI desligado ou inacessível'
        : `Erro na comparação (${err.code})`,
      message: err.message,
      issues: err.issues,
    });
    return null;
  }
}
