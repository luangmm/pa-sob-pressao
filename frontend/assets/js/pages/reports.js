/**
 * Tela G: Relatórios e Histórico
 * - Exibe ranking de maior tempo de espera, histórico de eventos e execuções da sessão.
 * - Atualiza as tabelas seletivamente durante buscas sem perder foco no input (Problema 1).
 * - Reinicia a reprodução temporal ao restaurar uma execução anterior da sessão (Problema 2).
 * - Usa o nome real do cenário executado nos arquivos exportados JSON/CSV (Problema 6).
 * - Não exibe a palavra literal "null" (Problema 7).
 */

import { getState, setState } from '../state.js';
import { resetPlayback } from '../playback.js';
import {
  executeSimulationOnApi,
  loadScenarioFromOfficialExamples,
} from '../simulation.js';
import {
  escapeHtml,
  formatDecimal,
  formatInteger,
  formatPercent,
  formatNullableText,
  renderRiskBadge,
  renderPatientStatusBadge,
  renderEventTypeBadge,
  downloadJsonFile,
  downloadCsvFile,
} from '../utils.js';

const RISKS = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];
const ALL_EVENT_TYPES = [
  'CHEGADA_PACIENTE',
  'INICIO_ATENDIMENTO',
  'FIM_ATENDIMENTO',
  'RECURSO_INDISPONIVEL',
  'RECURSO_DISPONIVEL',
];

function computeFilteredTablesData(state) {
  const result = state.lastSimulationResult;
  if (!result) {
    return { filteredRanking: [], filteredHistory: [], totalHistoryCount: 0, rankingRowsHtml: '', historyRowsHtml: '' };
  }

  const patientsById = new Map((result.patients || []).map((p) => [p.id, p]));
  const riskFilter = state.reportsRiskFilter || 'TODOS';
  const eventTypeFilter = state.reportsEventTypeFilter || 'TODOS';
  const searchQuery = (state.reportsSearchQuery || '').trim().toUpperCase();

  // 1. Ranking de maior tempo de espera
  const rawRanking = result.metrics?.wait_ranking || [];
  const filteredRanking = rawRanking.filter((item) => {
    const p = patientsById.get(item.patient_id);
    if (searchQuery && !String(item.patient_id).toUpperCase().includes(searchQuery)) return false;
    if (riskFilter !== 'TODOS' && p?.risk !== riskFilter) return false;
    return true;
  });

  const rankingRowsHtml = filteredRanking
    .map((item, idx) => {
      const p = patientsById.get(item.patient_id) || {};
      const limit = result.config?.wait_limits?.[p.risk] ?? 999999;
      const isExceeded = item.wait_minutes > limit;
      return `
        <tr>
          <td class="mono font-bold">#${idx + 1}</td>
          <td class="mono font-bold">${escapeHtml(item.patient_id)}</td>
          <td>${p.risk ? renderRiskBadge(p.risk) : '—'}</td>
          <td class="mono font-semibold">${formatInteger(item.wait_minutes)} min</td>
          <td class="mono">${formatDecimal(limit, 0)} min</td>
          <td>
            ${
              isExceeded
                ? '<span class="status-badge status-danger">Acima do Limite</span>'
                : '<span class="status-badge status-ok">Dentro do Limite</span>'
            }
          </td>
          <td class="mono">${escapeHtml(formatNullableText(p.arrival_timestamp, '—'))}</td>
          <td class="mono">${escapeHtml(formatNullableText(p.start_timestamp, 'Não iniciado'))}</td>
          <td class="mono">${escapeHtml(formatNullableText(p.end_timestamp, 'Não concluído'))}</td>
          <td class="mono">${escapeHtml(formatNullableText(p.resource_id, '—'))}</td>
          <td>${p.status ? renderPatientStatusBadge(p.status) : '—'}</td>
        </tr>
      `;
    })
    .join('');

  // 2. Histórico de eventos processados ordenado por sequence
  const sortedHistory = [...(result.event_history || [])].sort((a, b) => a.sequence - b.sequence);
  const filteredHistory = sortedHistory.filter((ev) => {
    if (eventTypeFilter !== 'TODOS' && ev.type !== eventTypeFilter) return false;
    if (searchQuery) {
      const matchPat = ev.patient_id && String(ev.patient_id).toUpperCase().includes(searchQuery);
      const matchRes = ev.resource_id && String(ev.resource_id).toUpperCase().includes(searchQuery);
      if (!matchPat && !matchRes) return false;
    }
    if (riskFilter !== 'TODOS') {
      if (!ev.patient_id) return false;
      const p = patientsById.get(ev.patient_id);
      if (p?.risk !== riskFilter) return false;
    }
    return true;
  });

  const historyRowsHtml = filteredHistory
    .map((ev) => {
      const pat = ev.patient_id ? patientsById.get(ev.patient_id) : null;
      return `
        <tr>
          <td class="mono font-semibold">${ev.sequence}</td>
          <td class="mono font-bold">${escapeHtml(ev.timestamp)}</td>
          <td class="mono text-muted">${ev.minute} min</td>
          <td>${renderEventTypeBadge(ev.type)}</td>
          <td class="mono font-bold">${escapeHtml(formatNullableText(ev.patient_id, '—'))}</td>
          <td>${pat?.risk ? renderRiskBadge(pat.risk) : '<span class="text-muted">—</span>'}</td>
          <td class="mono">${escapeHtml(formatNullableText(ev.resource_id, '—'))}</td>
          <td class="mono font-semibold">${formatInteger(ev.queue_size)}</td>
        </tr>
      `;
    })
    .join('');

  return {
    filteredRanking,
    filteredHistory,
    totalHistoryCount: sortedHistory.length,
    rankingRowsHtml,
    historyRowsHtml,
  };
}

/**
 * Atualiza seletivamente apenas os corpos das tabelas e contadores de relatórios,
 * preservando o foco e a posição do cursor no campo de pesquisa.
 */
export function updateReportsTablesOnly(container) {
  const state = getState();
  const {
    filteredRanking,
    filteredHistory,
    totalHistoryCount,
    rankingRowsHtml,
    historyRowsHtml,
  } = computeFilteredTablesData(state);

  const rankBadge = container.querySelector('#rep-ranking-count-badge');
  if (rankBadge) {
    rankBadge.textContent = `${formatInteger(filteredRanking.length)} pacientes`;
  }

  const rankTbody = container.querySelector('#rep-ranking-tbody');
  if (rankTbody) {
    rankTbody.innerHTML =
      rankingRowsHtml ||
      '<tr><td colspan="11" class="text-center text-muted">Nenhum paciente corresponde aos filtros.</td></tr>';
  }

  const histBadge = container.querySelector('#rep-history-count-badge');
  if (histBadge) {
    histBadge.textContent = `${formatInteger(filteredHistory.length)} de ${formatInteger(totalHistoryCount)} eventos`;
  }

  const histTbody = container.querySelector('#rep-history-tbody');
  if (histTbody) {
    histTbody.innerHTML =
      historyRowsHtml ||
      '<tr><td colspan="8" class="text-center text-muted">Nenhum evento corresponde aos filtros selecionados.</td></tr>';
  }
}

export function renderReportsPage(container) {
  const state = getState();
  const result = state.lastSimulationResult;
  const meta = state.lastSimulationMeta;

  if (!result) {
    container.innerHTML = `
      <div class="view-animate">
        <div class="page-header">
          <div class="page-header-info">
            <h3>Relatórios &amp; Histórico</h3>
            <p>Ranking de maior tempo de espera, auditoria de eventos e exportação de dados em JSON e CSV.</p>
          </div>
        </div>

        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
            </svg>
          </div>
          <h4>Sem resultados para exibir nos relatórios</h4>
          <p>Execute uma simulação ou carregue um dos exemplos oficiais do backend para consultar rankings e exportar dados.</p>
          <div style="display:flex; gap:0.75rem; flex-wrap:wrap; justify-content:center;">
            <button type="button" class="btn btn-primary" id="btn-rep-run">Executar Simulação Agora</button>
            <button type="button" class="btn btn-outline" id="btn-rep-load-crise">Carregar Exemplo Oficial: Crise</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#btn-rep-run')?.addEventListener('click', () => {
      executeSimulationOnApi({ navigateToDashboard: false });
    });
    container.querySelector('#btn-rep-load-crise')?.addEventListener('click', () => {
      loadScenarioFromOfficialExamples('crise', { onlyDraft: false });
    });
    return;
  }

  const originScenario = (meta?.scenarioName || 'personalizado').toUpperCase();
  const originSource = meta?.sourceLabel || 'Simulação no servidor';
  const sortedHistory = [...(result.event_history || [])].sort((a, b) => a.sequence - b.sequence);

  const sessionRunsRows = (state.sessionRuns || [])
    .map(
      (run, idx) => `
      <tr>
        <td class="mono">${escapeHtml(run.executedAt)}</td>
        <td class="font-semibold">${escapeHtml(String(run.scenario).toUpperCase())}</td>
        <td><span class="status-badge status-info">${escapeHtml(run.strategy)}</span></td>
        <td class="mono">${formatInteger(run.doctors)} méd. • α=${formatDecimal(run.alpha, 1)}</td>
        <td class="mono">${formatInteger(run.treated)} / ${formatInteger(run.received)}</td>
        <td class="mono font-semibold">${formatDecimal(run.averageWait, 2)} min</td>
        <td class="mono">${formatInteger(run.maxWait)} min</td>
        <td class="mono">${formatInteger(run.exceededCount)} (${formatPercent(run.exceededPercentage, 1)})</td>
        <td class="mono">${escapeHtml(run.finalTimestamp)}</td>
        <td class="text-right">
          <button type="button" class="btn btn-outline btn-sm" data-restore-run="${idx}">
            Restaurar
          </button>
        </td>
      </tr>
    `
    )
    .join('');

  container.innerHTML = `
    <div class="view-animate stack-lg">
      <div class="page-header" style="margin-bottom:0.1rem;">
        <div class="page-header-info">
          <h3>Relatórios — Cenário ${escapeHtml(originScenario)} (${escapeHtml(result.strategy)})</h3>
          <p>
            Origem: <strong>${escapeHtml(originSource)}</strong> •
            Filtre por risco, pesquise por ID e exporte os dados desta execução em JSON ou CSV.
          </p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-outline btn-sm" id="btn-export-json">
            Exportar JSON
          </button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-export-patients-csv">
            Exportar Pacientes CSV
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-export-history-csv">
            Exportar Histórico CSV
          </button>
        </div>
      </div>

      <!-- Barra de Filtros -->
      <div class="card">
        <div class="card-body">
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label" for="rep-search">Pesquisar por ID (Paciente ou Médico)</label>
              <input
                id="rep-search"
                type="search"
                class="form-control mono"
                placeholder="Ex.: C019, P001, MEDICO_01..."
                value="${escapeHtml(state.reportsSearchQuery)}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="rep-risk-filter">Classificação de Risco</label>
              <select id="rep-risk-filter" class="form-control">
                <option value="TODOS" ${state.reportsRiskFilter === 'TODOS' ? 'selected' : ''}>Todas as Classificações</option>
                ${RISKS.map((r) => `<option value="${r}" ${state.reportsRiskFilter === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="rep-event-filter">Tipo de Evento no Histórico</label>
              <select id="rep-event-filter" class="form-control">
                <option value="TODOS" ${state.reportsEventTypeFilter === 'TODOS' ? 'selected' : ''}>Todos os Eventos</option>
                ${ALL_EVENT_TYPES.map((t) => `<option value="${t}" ${state.reportsEventTypeFilter === t ? 'selected' : ''}>${t}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
      </div>

      <!-- 1. Ranking de Maior Tempo de Espera -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">1. Ranking de Maior Tempo de Espera</div>
            <div class="card-subtitle">Pacientes ordenados da maior para a menor espera observada</div>
          </div>
          <span class="status-badge status-info" id="rep-ranking-count-badge">0 pacientes</span>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-container" style="border:none; border-radius:0; max-height:400px; overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Posição</th>
                  <th>Paciente</th>
                  <th>Risco</th>
                  <th>Tempo de Espera</th>
                  <th>Limite</th>
                  <th>Situação</th>
                  <th>Chegada</th>
                  <th>Início</th>
                  <th>Término</th>
                  <th>Médico</th>
                  <th>Status Final</th>
                </tr>
              </thead>
              <tbody id="rep-ranking-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 2. Histórico Cronológico de Eventos Processados -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">2. Histórico Cronológico de Eventos Processados</div>
            <div class="card-subtitle">Sequência completa de chegadas, alocações, términos e mudanças de escala</div>
          </div>
          <span class="status-badge status-info" id="rep-history-count-badge">0 eventos</span>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-container" style="border:none; border-radius:0; max-height:420px; overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Seq</th>
                  <th>Horário</th>
                  <th>Minuto</th>
                  <th>Evento</th>
                  <th>Paciente</th>
                  <th>Risco</th>
                  <th>Médico</th>
                  <th>Fila Após Evento</th>
                </tr>
              </thead>
              <tbody id="rep-history-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 3. Histórico de Execuções da Sessão -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">3. Simulações Executadas nesta Sessão</div>
            <div class="card-subtitle">Clique em "Restaurar" para inspecionar novamente qualquer execução anterior</div>
          </div>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-container" style="border:none; border-radius:0;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Hora</th>
                  <th>Cenário</th>
                  <th>Estratégia</th>
                  <th>Parâmetros</th>
                  <th>Atendidos</th>
                  <th>Espera Média</th>
                  <th>Maior Espera</th>
                  <th>Acima do Limite</th>
                  <th>Término</th>
                  <th class="text-right">Ação</th>
                </tr>
              </thead>
              <tbody>
                ${sessionRunsRows || '<tr><td colspan="10" class="text-center text-muted">Nenhuma execução registrada na sessão.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  updateReportsTablesOnly(container);

  // Filtros seletivos (usando scope: 'filter-reports' para preservar o foco no input!)
  container.querySelector('#rep-search')?.addEventListener('input', (e) => {
    setState({ reportsSearchQuery: e.target.value }, { scope: 'filter-reports' });
  });

  container.querySelector('#rep-risk-filter')?.addEventListener('change', (e) => {
    setState({ reportsRiskFilter: e.target.value }, { scope: 'filter-reports' });
  });

  container.querySelector('#rep-event-filter')?.addEventListener('change', (e) => {
    setState({ reportsEventTypeFilter: e.target.value }, { scope: 'filter-reports' });
  });

  // Restaurar execução da sessão (reiniciando também o playback!)
  container.querySelectorAll('[data-restore-run]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.getAttribute('data-restore-run'), 10);
      const entry = getState().sessionRuns[idx];
      if (entry && entry.rawResult) {
        const restored = structuredClone(entry.rawResult);
        resetPlayback((restored.event_history || []).length, { jumpToEnd: false });
        setState({
          lastSimulationResult: restored,
          lastSimulationSource: entry.source,
          lastSimulationMeta: entry.metaSnapshot || {
            scenarioName: entry.scenario,
            strategy: entry.strategy,
            doctors: entry.doctors,
            alpha: entry.alpha,
            sourceLabel: entry.source,
            executedAt: entry.executedAt,
          },
        });
      }
    });
  });

  // Exportações JSON e CSV usando o cenário de origem real do resultado (Problema 6 corrigido)
  const slugScenario = String(meta?.scenarioName || 'simulacao')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');

  container.querySelector('#btn-export-json')?.addEventListener('click', () => {
    const filename = `simulacao_${slugScenario}_${result.strategy.toLowerCase()}.json`;
    downloadJsonFile(filename, result);
  });

  container.querySelector('#btn-export-patients-csv')?.addEventListener('click', () => {
    const headers = [
      'id',
      'risk',
      'status',
      'arrival_timestamp',
      'arrival_minute',
      'start_timestamp',
      'start_minute',
      'end_timestamp',
      'end_minute',
      'duration_minutes',
      'wait_minutes',
      'resource_id',
    ];
    const rows = (result.patients || []).map((p) => [
      p.id,
      p.risk,
      p.status,
      p.arrival_timestamp,
      p.arrival_minute,
      p.start_timestamp ?? '',
      p.start_minute ?? '',
      p.end_timestamp ?? '',
      p.end_minute ?? '',
      p.duration_minutes,
      p.wait_minutes,
      p.resource_id ?? '',
    ]);
    downloadCsvFile(`pacientes_${slugScenario}_${result.strategy.toLowerCase()}.csv`, headers, rows);
  });

  container.querySelector('#btn-export-history-csv')?.addEventListener('click', () => {
    const headers = [
      'sequence',
      'timestamp',
      'minute',
      'type',
      'patient_id',
      'resource_id',
      'queue_size',
    ];
    const rows = sortedHistory.map((ev) => [
      ev.sequence,
      ev.timestamp,
      ev.minute,
      ev.type,
      ev.patient_id ?? '',
      ev.resource_id ?? '',
      ev.queue_size,
    ]);
    downloadCsvFile(
      `historico_${slugScenario}_${result.strategy.toLowerCase()}.csv`,
      headers,
      rows
    );
  });
}
