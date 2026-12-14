/**
 * Configuração global do frontend PA Sob Pressão.
 * A URL base padrão aponta para http://127.0.0.1:8000 conforme o contrato 1.0.0 da API.
 */

const STORAGE_KEY_API_URL = 'pa_sob_pressao_api_base_url';

export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8000';

export function normalizeApiBaseUrl(value) {
  const raw = String(value || '').trim() || DEFAULT_API_BASE_URL;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new TypeError('Informe uma URL HTTP ou HTTPS valida.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError('A URL da API deve usar HTTP ou HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new TypeError('A URL da API nao pode conter usuario ou senha.');
  }
  if (parsed.search || parsed.hash) {
    throw new TypeError('A URL da API nao pode conter consulta ou fragmento.');
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  return parsed.toString().replace(/\/+$/, '');
}

export function getApiBaseUrl() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_API_URL);
    return normalizeApiBaseUrl(saved || DEFAULT_API_BASE_URL);
  } catch {
    return DEFAULT_API_BASE_URL;
  }
}

export function setApiBaseUrl(url) {
  const clean = normalizeApiBaseUrl(url);
  try {
    localStorage.setItem(STORAGE_KEY_API_URL, clean);
  } catch {
    // Ignorar caso localStorage esteja indisponível no navegador
  }
  return clean;
}

export const DEFAULT_CONFIG_FALLBACK = {
  api_version: '1.0.0',
  defaults: {
    number_of_doctors: 2,
    alpha: 1.0,
    base_priorities: {
      VERMELHO: 100.0,
      LARANJA: 80.0,
      AMARELO: 60.0,
      VERDE: 40.0,
      AZUL: 20.0,
    },
    wait_limits: {
      VERMELHO: 0.0,
      LARANJA: 10.0,
      AMARELO: 60.0,
      VERDE: 120.0,
      AZUL: 240.0,
    },
  },
  risks: ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'],
  strategies: ['FIFO', 'PRIORIDADE'],
  input_event_types: ['CHEGADA_PACIENTE', 'RECURSO_INDISPONIVEL', 'RECURSO_DISPONIVEL'],
  resource_ids: ['MEDICO_01', 'MEDICO_02'],
  time_unit: 'minutes',
  timestamp_format: 'HH:MM (horas podem exceder 23)',
  academic_notice: 'Simulação acadêmica de estruturas de dados. Não é um protocolo clínico.',
};

export const RISK_META = {
  VERMELHO: {
    key: 'VERMELHO',
    label: 'Vermelho — Emergência',
    shortLabel: 'Vermelho',
    color: '#e53935',
    bg: '#fef2f2',
    border: '#fecaca',
    defaultPriority: 100,
    defaultLimit: 0,
  },
  LARANJA: {
    key: 'LARANJA',
    label: 'Laranja — Muito Urgente',
    shortLabel: 'Laranja',
    color: '#fb8c00',
    bg: '#fff7ed',
    border: '#fed7aa',
    defaultPriority: 80,
    defaultLimit: 10,
  },
  AMARELO: {
    key: 'AMARELO',
    label: 'Amarelo — Urgente',
    shortLabel: 'Amarelo',
    color: '#d97706',
    bg: '#fefce8',
    border: '#fef08a',
    defaultPriority: 60,
    defaultLimit: 60,
  },
  VERDE: {
    key: 'VERDE',
    label: 'Verde — Pouco Urgente',
    shortLabel: 'Verde',
    color: '#2e7d32',
    bg: '#f0fdf4',
    border: '#bbf7d0',
    defaultPriority: 40,
    defaultLimit: 120,
  },
  AZUL: {
    key: 'AZUL',
    label: 'Azul — Não Urgente',
    shortLabel: 'Azul',
    color: '#1e88e5',
    bg: '#eff6ff',
    border: '#bfdbfe',
    defaultPriority: 20,
    defaultLimit: 240,
  },
};

export const EVENT_TYPE_META = {
  CHEGADA_PACIENTE: {
    label: 'Chegada de Paciente',
    badgeClass: 'status-info',
    isExternal: true,
    sortOrder: 3,
  },
  RECURSO_INDISPONIVEL: {
    label: 'Médico Indisponível',
    badgeClass: 'status-danger',
    isExternal: true,
    sortOrder: 1,
  },
  RECURSO_DISPONIVEL: {
    label: 'Médico Disponível',
    badgeClass: 'status-ok',
    isExternal: true,
    sortOrder: 2,
  },
  INICIO_ATENDIMENTO: {
    label: 'Início de Atendimento',
    badgeClass: 'status-info',
    isExternal: false,
    sortOrder: 4,
  },
  FIM_ATENDIMENTO: {
    label: 'Fim de Atendimento',
    badgeClass: 'status-ok',
    isExternal: false,
    sortOrder: 0,
  },
};

export const STRATEGY_META = {
  FIFO: {
    key: 'FIFO',
    title: 'FIFO — Ordem de Chegada',
    subtitle: 'Fila clássica (deque) por horário de chegada e desempate alfabético por ID.',
  },
  PRIORIDADE: {
    key: 'PRIORIDADE',
    title: 'PRIORIDADE — Risco e Espera',
    subtitle: 'Fila de prioridade (heap) combinando gravidade inicial e tempo de espera acumulado.',
  },
};

export const SCENARIO_CATALOG_FALLBACK = [
  {
    name: 'normal',
    description: 'Chegadas espaçadas e dois médicos, sem formação prolongada de fila.',
    number_of_doctors: 2,
    patient_count: 6,
  },
  {
    name: 'sobrecarga',
    description: 'Chegadas concentradas e dois médicos, com competição por recursos.',
    number_of_doctors: 2,
    patient_count: 12,
  },
  {
    name: 'crise',
    description: '20 chegadas simultâneas (2 vermelhos, 6 amarelos, 12 verdes); um médico indisponível por 40 minutos.',
    number_of_doctors: 2,
    patient_count: 20,
  },
];
