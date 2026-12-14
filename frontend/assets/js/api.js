/**
 * Módulo dedicado às requisições HTTP para o backend FastAPI (Contrato 1.0.0)
 * e carregamento opcional dos arquivos de exemplo oficiais gerados pelo backend.
 */

import { getApiBaseUrl } from './config.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', issues = [], isOffline = false } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.issues = Array.isArray(issues) ? issues : [];
    this.isOffline = isOffline;
  }
}

async function httpRequest(path, options = {}) {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path}`;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const fetchOptions = {
    method: options.method || 'GET',
    signal: controller.signal,
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  };

  try {
    const response = await fetch(url, fetchOptions);
    let payload = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        payload = await response.json();
      } catch (err) {
        if (controller.signal.aborted) throw err;
      }
    } else {
      // Consumir o corpo também sob o mesmo prazo, inclusive nos erros HTTP.
      await response.text();
    }
    if (!response.ok) {
      const errorObj = payload?.error || {};
      throw new ApiClientError(errorObj.message || `Erro HTTP ${response.status} ao acessar ${path}.`, {
        status: response.status,
        code: errorObj.code || (response.status === 404 ? 'NOT_FOUND' : response.status === 422 ? 'VALIDATION_ERROR' : 'HTTP_ERROR'),
        issues: errorObj.issues || [],
      });
    }
    if (payload === null || typeof payload !== 'object') {
      throw new ApiClientError(`O servidor retornou uma resposta inválida ou vazia ao acessar ${path}.`, {
        status: response.status, code: 'INVALID_RESPONSE',
      });
    }
    return payload;
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    const isTimeout = controller.signal.aborted;
    throw new ApiClientError(
      isTimeout
        ? `Tempo limite excedido (${Math.round(timeoutMs / 1000)}s) ao receber a resposta completa do servidor em ${baseUrl}.`
        : `Não foi possível conectar ao servidor em ${baseUrl}. Verifique o backend e a origem permitida pelo CORS.`,
      { code: isTimeout ? 'REQUEST_TIMEOUT' : 'BACKEND_OFFLINE', isOffline: !isTimeout }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * GET /health
 */
export async function fetchHealth() {
  return httpRequest('/health');
}

/**
 * GET /api/v1/config
 */
export async function fetchApiConfig() {
  return httpRequest('/api/v1/config');
}

/**
 * GET /api/v1/scenarios
 */
export async function fetchScenariosList() {
  return httpRequest('/api/v1/scenarios');
}

/**
 * GET /api/v1/scenarios/{nome}
 */
export async function fetchScenarioByName(name) {
  const cleanName = encodeURIComponent(String(name).trim().toLowerCase());
  return httpRequest(`/api/v1/scenarios/${cleanName}`);
}

/**
 * POST /api/v1/simulations
 * Envia exclusivamente { strategy, config, events }
 */
export async function postSimulation({ strategy, config, events }) {
  const body = {
    strategy,
    config,
    events,
  };
  return httpRequest('/api/v1/simulations', {
    method: 'POST',
    body,
  });
}

/**
 * POST /api/v1/simulations/compare
 * Envia exclusivamente { config, events } (sem strategy, name ou description)
 */
export async function postComparison({ config, events }) {
  const body = {
    config,
    events,
  };
  return httpRequest('/api/v1/simulations/compare', {
    method: 'POST',
    body,
  });
}

/**
 * Carrega os arquivos JSON reais gerados pelo backend (copiados de docs/examples/)
 * para validação dos componentes ou inspeção quando o backend ainda não foi iniciado.
 */
export async function loadOfficialExampleJson(filename) {
  const response = await fetch(`./assets/examples/${filename}`);
  if (!response.ok) {
    throw new Error(`Não foi possível carregar o arquivo de exemplo local: ${filename}`);
  }
  const data = await response.json();
  if (!data || typeof data !== 'object') {
    throw new Error(`Arquivo de exemplo inválido: ${filename}`);
  }
  return data;
}
