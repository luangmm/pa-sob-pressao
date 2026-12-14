/**
 * Funções utilitárias para formatação, validação de tempo, geração confiável de IDs,
 * ordenação determinística de eventos e exportação de relatórios JSON/CSV.
 */

import { RISK_META, EVENT_TYPE_META } from './config.js';

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDecimal(value, decimals = 2) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatInteger(value) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  return Math.round(Number(value)).toLocaleString('pt-BR');
}

export function formatPercent(value, decimals = 1) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatMinutesLabel(value, decimals = 1) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  if (Number.isInteger(num)) {
    return `${num} min`;
  }
  return `${formatDecimal(num, decimals)} min`;
}

/**
 * Formata campos opcionais que podem ser null na resposta da API (ex.: start_timestamp,
 * end_timestamp, resource_id) sem exibir a palavra técnica "null" na interface.
 */
export function formatNullableText(value, fallback = '—') {
  if (value === null || value === undefined || String(value).trim() === '') {
    return fallback;
  }
  return String(value);
}

/**
 * Valida string HH:MM conforme contrato do backend:
 * 2 a 6 dígitos nas horas e exatamente 2 dígitos (00 a 59) nos minutos.
 */
export function isValidTimestamp(value) {
  if (typeof value !== 'string') return false;
  return /^[0-9]{2,6}:[0-5][0-9]$/.test(value.trim());
}

export function parseTimestampToMinutes(value) {
  if (!isValidTimestamp(value)) return null;
  const [hoursStr, minutesStr] = value.trim().split(':');
  return parseInt(hoursStr, 10) * 60 + parseInt(minutesStr, 10);
}

export function formatMinutesToTimestamp(totalMinutes) {
  if (totalMinutes === null || totalMinutes === undefined || Number.isNaN(Number(totalMinutes))) {
    return '00:00';
  }
  const mins = Math.max(0, Math.floor(Number(totalMinutes)));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function generateDoctorIds(numberOfDoctors) {
  const parsed = Number(numberOfDoctors);
  const count = Number.isInteger(parsed) && parsed >= 1 ? Math.min(100, parsed) : 1;
  const list = [];
  for (let i = 1; i <= count; i += 1) {
    list.push(`MEDICO_${String(i).padStart(2, '0')}`);
  }
  return list;
}

/**
 * Gera de forma confiável o próximo ID de paciente disponível, evitando colisões
 * mesmo após exclusões intermediárias na lista de eventos.
 */
export function generateNextAvailablePatientId(events = [], scenarioName = '') {
  const usedIds = new Set();
  for (const ev of events) {
    if (ev && ev.patient_id) {
      usedIds.add(String(ev.patient_id).trim().toUpperCase());
    }
  }

  let prefix = 'P';
  const scen = String(scenarioName || '').trim().toLowerCase();
  if (scen === 'normal') prefix = 'N';
  else if (scen === 'sobrecarga') prefix = 'S';
  else if (scen === 'crise') prefix = 'C';

  let candidateNumber = 1;
  while (candidateNumber <= 99999) {
    const candidateId = `${prefix}${String(candidateNumber).padStart(3, '0')}`;
    if (!usedIds.has(candidateId.toUpperCase())) {
      return candidateId;
    }
    candidateNumber += 1;
  }
  return `P${Date.now()}`;
}

/**
 * Ordena eventos de entrada cronologicamente por minuto, tipo de evento (regra do motor)
 * e identificador lexicográfico, preservando o índice original (`originalIndex`) no array.
 */
export function sortEventsChronologically(events = []) {
  return events
    .map((ev, originalIndex) => {
      const parsedMin = parseTimestampToMinutes(ev?.timestamp);
      const typeOrder = EVENT_TYPE_META[ev?.type]?.sortOrder ?? 9;
      const entityKey = String(ev?.patient_id || ev?.resource_id || '');
      return {
        ...ev,
        originalIndex,
        sortMinute: parsedMin !== null ? parsedMin : Number.MAX_SAFE_INTEGER,
        typeOrder,
        entityKey,
      };
    })
    .sort((a, b) => {
      if (a.sortMinute !== b.sortMinute) return a.sortMinute - b.sortMinute;
      if (a.typeOrder !== b.typeOrder) return a.typeOrder - b.typeOrder;
      if (a.entityKey !== b.entityKey) return a.entityKey < b.entityKey ? -1 : 1;
      return a.originalIndex - b.originalIndex;
    });
}

export function renderRiskBadge(risk) {
  if (!risk) return '<span class="text-muted">—</span>';
  const meta = RISK_META[risk] || { shortLabel: risk };
  return `<span class="risk-badge risk-${escapeHtml(risk)}">${escapeHtml(meta.shortLabel)}</span>`;
}

export function renderPatientStatusBadge(status) {
  if (!status) return '<span class="text-muted">—</span>';
  const labels = {
    ATENDIDO: 'Atendido',
    EM_ATENDIMENTO: 'Em Atendimento',
    AGUARDANDO: 'Aguardando',
  };
  return `<span class="status-badge status-${escapeHtml(status)}">${escapeHtml(labels[status] || status)}</span>`;
}

export function renderResourceStatusBadge(status) {
  if (!status) return '<span class="text-muted">—</span>';
  const normalizedClass = status
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const labels = {
    DISPONIVEL: 'Disponível',
    OCUPADO: 'Ocupado',
    INDISPONIVEL: 'Indisponível',
  };
  return `<span class="status-badge status-${escapeHtml(normalizedClass)}">${escapeHtml(labels[normalizedClass] || status)}</span>`;
}

export function renderEventTypeBadge(type) {
  if (!type) return '<span class="text-muted">—</span>';
  const meta = EVENT_TYPE_META[type] || { label: type, badgeClass: 'status-info' };
  return `<span class="status-badge ${escapeHtml(meta.badgeClass)}">${escapeHtml(meta.label)}</span>`;
}

export function downloadJsonFile(filename, dataObj) {
  const jsonString = JSON.stringify(dataObj, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  triggerDownload(filename, blob);
}

export function downloadCsvFile(filename, headers, rows) {
  const escapeCsvCell = (cell) => {
    if (cell === null || cell === undefined) return '';
    let str = String(cell);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(filename, blob);
}

function triggerDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
