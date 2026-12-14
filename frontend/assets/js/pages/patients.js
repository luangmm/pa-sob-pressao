/**
 * Tela C: Gerenciamento dos Eventos e Pacientes
 * - Gera automaticamente o próximo ID disponível sem colisões após exclusão (Problema 3).
 * - Ordena efetivamente a tabela de eventos em ordem cronológica determinística (Problema 4).
 * - Atualiza a busca de pacientes seletivamente sem perder foco ou posição do cursor (Problema 1).
 * - Substitui a exibição literal de "null" por rótulos claros (Problema 7).
 */

import { getState, setState, setAlert, isDraftOutOfSyncWithSimulation } from '../state.js';
import {
  sanitizeInputEvents,
  sanitizeConfig,
  executeSimulationOnApi,
  loadScenarioIntoDraft,
} from '../simulation.js';
import {
  escapeHtml,
  formatInteger,
  formatNullableText,
  generateDoctorIds,
  generateNextAvailablePatientId,
  sortEventsChronologically,
  isValidTimestamp,
  renderRiskBadge,
  renderPatientStatusBadge,
  renderEventTypeBadge,
} from '../utils.js';

const RISKS = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];

function buildFilteredPatientsRowsHtml(state) {
  const simResult = state.lastSimulationResult;
  const returnedPatients = simResult?.patients || [];
  const searchQuery = (state.patientsSearchQuery || '').trim().toUpperCase();
  const riskFilter = state.patientsRiskFilter || 'TODOS';
  const statusFilter = state.patientsStatusFilter || 'TODOS';

  const filteredPatients = returnedPatients.filter((p) => {
    if (searchQuery && !String(p.id).toUpperCase().includes(searchQuery)) return false;
    if (riskFilter !== 'TODOS' && p.risk !== riskFilter) return false;
    if (statusFilter !== 'TODOS' && p.status !== statusFilter) return false;
    return true;
  });

  const rowsHtml = filteredPatients
    .map((p) => {
      const riskLimit = simResult?.config?.wait_limits?.[p.risk] ?? 999999;
      const exceeded = p.wait_minutes > riskLimit;
      const startLabel = p.start_timestamp
        ? `${escapeHtml(p.start_timestamp)} <span class="text-muted">(${p.start_minute}m)</span>`
        : '<span class="text-muted">Não iniciado</span>';
      const endLabel = p.end_timestamp
        ? `${escapeHtml(p.end_timestamp)} <span class="text-muted">(${p.end_minute}m)</span>`
        : '<span class="text-muted">Não concluído</span>';

      return `
        <tr>
          <td class="mono font-bold">${escapeHtml(p.id)}</td>
          <td>${renderRiskBadge(p.risk)}</td>
          <td>${renderPatientStatusBadge(p.status)}</td>
          <td class="mono">${escapeHtml(p.arrival_timestamp)} <span class="text-muted">(${p.arrival_minute}m)</span></td>
          <td class="mono">${startLabel}</td>
          <td class="mono">${endLabel}</td>
          <td class="mono">${formatInteger(p.duration_minutes)} min</td>
          <td class="mono font-semibold">
            ${formatInteger(p.wait_minutes)} min
            ${exceeded ? '<span class="status-badge status-danger" style="margin-left:4px;">Acima do limite</span>' : ''}
          </td>
          <td class="mono">${escapeHtml(formatNullableText(p.resource_id, '—'))}</td>
        </tr>
      `;
    })
    .join('');

  return {
    totalCount: returnedPatients.length,
    filteredCount: filteredPatients.length,
    rowsHtml,
    hasSimulation: Boolean(simResult),
  };
}

/**
 * Atualiza seletivamente apenas a tabela de pacientes retornados quando o usuário digita
 * na busca ou altera filtros, mantendo o foco e o cursor intactos no input.
 */
export function updateReturnedPatientsTableOnly(container) {
  const state = getState();
  const { totalCount, filteredCount, rowsHtml, hasSimulation } = buildFilteredPatientsRowsHtml(state);

  const countBadge = container.querySelector('#patients-result-count-badge');
  if (countBadge) {
    countBadge.textContent = `${formatInteger(filteredCount)} de ${formatInteger(totalCount)} pacientes`;
  }

  const host = container.querySelector('#returned-patients-table-host');
  if (!host) return;

  if (!hasSimulation) {
    host.innerHTML = `<div class="text-muted text-center" style="padding:1.75rem;">Execute uma simulação para consultar os horários de atendimento, tempos de espera e médicos alocados para cada paciente.</div>`;
  } else if (filteredCount === 0) {
    host.innerHTML = `<div class="text-muted text-center" style="padding:1.75rem;">Nenhum paciente encontrado para o filtro informado.</div>`;
  } else {
    host.innerHTML = `
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Risco</th>
              <th>Status Final</th>
              <th>Chegada</th>
              <th>Início Atendimento</th>
              <th>Fim Atendimento</th>
              <th>Duração</th>
              <th>Tempo de Espera</th>
              <th>Médico Alocado</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }
}

export function renderPatientsPage(container) {
  const state = getState();
  const events = state.draftEvents || [];
  const numDoctors = state.draftConfig?.number_of_doctors || 2;
  const doctorIds = generateDoctorIds(numDoctors);

  // Geração confiável do próximo ID livre (Problema 3 corrigido)
  const suggestedId = generateNextAvailablePatientId(events, state.activeScenarioName);

  // Ordenação cronológica determinística por minuto, tipo de evento e ID (Problema 4 corrigido)
  const sortedEvents = sortEventsChronologically(events);

  const eventsTableRows = sortedEvents
    .map(
      (ev, idx) => `
      <tr>
        <td class="mono text-muted">${idx + 1}</td>
        <td class="mono font-semibold">${escapeHtml(ev.timestamp)} <span class="text-muted">(${ev.sortMinute}m)</span></td>
        <td>${renderEventTypeBadge(ev.type)}</td>
        <td class="mono font-semibold">${escapeHtml(formatNullableText(ev.patient_id, '—'))}</td>
        <td>${ev.risk ? renderRiskBadge(ev.risk) : '<span class="text-muted">—</span>'}</td>
        <td class="mono">${ev.duration ? `${formatInteger(ev.duration)} min` : '—'}</td>
        <td class="mono">${escapeHtml(formatNullableText(ev.resource_id, '—'))}</td>
        <td class="text-right">
          <button type="button" class="btn btn-danger btn-sm" data-remove-event="${ev.originalIndex}">
            Remover
          </button>
        </td>
      </tr>
    `
    )
    .join('');

  const { totalCount, filteredCount } = buildFilteredPatientsRowsHtml(state);
  const simMeta = state.lastSimulationMeta;
  const outOfSync = isDraftOutOfSyncWithSimulation(state);

  const payloadPreview = JSON.stringify(
    {
      strategy: state.draftStrategy || 'PRIORIDADE',
      config: sanitizeConfig(state.draftConfig),
      events: sanitizeInputEvents(state.draftEvents),
    },
    null,
    2
  );

  container.innerHTML = `
    <div class="view-animate stack-lg">
      <div class="page-header" style="margin-bottom:0.1rem;">
        <div class="page-header-info">
          <h3>Pacientes &amp; Agenda de Eventos</h3>
          <p>
            Cadastre pacientes fictícios ou indisponibilidades médicas para testar cenários personalizados e consulte pacientes por ID.
          </p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-outline btn-sm" id="btn-pat-reload-scenario">
            Restaurar Cenário (${escapeHtml((state.activeScenarioName || 'crise').toUpperCase())})
          </button>
          <button type="button" class="btn btn-danger btn-sm" id="btn-pat-clear-events">
            Limpar Eventos
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-pat-execute">
            ▶ Executar Simulação Agora
          </button>
        </div>
      </div>

      <!-- Formulários de Inserção de Eventos Externos -->
      <div class="grid-2" style="margin-bottom:0;">
        <!-- Adicionar Paciente -->
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Adicionar Chegada de Paciente</div>
              <div class="card-subtitle">Inclui um novo paciente fictício na agenda da simulação</div>
            </div>
          </div>
          <form id="form-add-patient" class="card-body stack-md" novalidate>
            <div class="form-row-2">
              <div class="form-group">
                <label class="form-label" for="pat-input-id">
                  <span>ID do Paciente</span>
                  <span class="form-hint">Sugestão livre</span>
                </label>
                <input id="pat-input-id" type="text" class="form-control mono" value="${escapeHtml(suggestedId)}" maxlength="100" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="pat-input-risk">Classificação de Risco</label>
                <select id="pat-input-risk" class="form-control">
                  ${RISKS.map((r) => `<option value="${r}" ${r === 'VERMELHO' ? 'selected' : ''}>${r}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="form-row-2">
              <div class="form-group">
                <label class="form-label" for="pat-input-time">
                  <span>Horário de Chegada</span>
                  <span class="form-hint">Formato HH:MM</span>
                </label>
                <input id="pat-input-time" type="text" class="form-control mono" value="08:00" placeholder="08:00" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="pat-input-duration">
                  <span>Duração do Atendimento</span>
                  <span class="form-hint">Minutos (&gt; 0)</span>
                </label>
                <input id="pat-input-duration" type="number" min="1" step="1" class="form-control mono" value="15" required />
              </div>
            </div>

            <button type="submit" class="btn btn-primary">
              + Adicionar Paciente
            </button>
          </form>
        </div>

        <!-- Adicionar Evento de Médico -->
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Disponibilidade de Médicos</div>
              <div class="card-subtitle">Programa pausas ou retornos da equipe médica durante o plantão</div>
            </div>
          </div>
          <form id="form-add-resource-event" class="card-body stack-md" novalidate>
            <div class="form-row-2">
              <div class="form-group">
                <label class="form-label" for="res-input-type">Ação na Escala</label>
                <select id="res-input-type" class="form-control">
                  <option value="RECURSO_INDISPONIVEL">Tornar Médico Indisponível</option>
                  <option value="RECURSO_DISPONIVEL">Tornar Médico Disponível</option>
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="res-input-id">Médico</label>
                <select id="res-input-id" class="form-control mono">
                  ${doctorIds.map((id) => `<option value="${id}">${id}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="res-input-time">
                <span>Horário do Evento</span>
                <span class="form-hint">Formato HH:MM (ex.: 08:10, 08:50)</span>
              </label>
              <input id="res-input-time" type="text" class="form-control mono" value="08:20" placeholder="08:20" required />
            </div>

            <button type="submit" class="btn btn-secondary">
              + Adicionar Evento de Médico
            </button>
          </form>
        </div>
      </div>

      <!-- Lista de Eventos de Entrada Ordenada Cronologicamente -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Eventos de Entrada Programados (${formatInteger(events.length)} eventos)</div>
            <div class="card-subtitle">Exibidos em ordem cronológica de execução (horário, prioridade de lote e identificador)</div>
          </div>
          <span class="status-badge status-info">Cenário Base: ${escapeHtml((state.activeScenarioName || 'crise').toUpperCase())}</span>
        </div>

        <div class="card-body" style="padding:0;">
          ${
            events.length === 0
              ? `<div style="padding:2rem; text-align:center;" class="text-muted">Nenhum evento na lista. Uma simulação sem eventos é válida e encerra imediatamente em 00:00.</div>`
              : `
                <div class="table-container" style="border:none; border-radius:0; max-height:380px; overflow-y:auto;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Ordem</th>
                        <th>Horário</th>
                        <th>Evento</th>
                        <th>Paciente</th>
                        <th>Risco</th>
                        <th>Duração</th>
                        <th>Médico</th>
                        <th class="text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${eventsTableRows}
                    </tbody>
                  </table>
                </div>
              `
          }
        </div>
      </div>

      <!-- Consulta e Pesquisa de Pacientes Retornados pela Simulação -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">
              Consulta de Pacientes nos Resultados Processados
              ${simMeta ? `— Cenário ${escapeHtml(simMeta.scenarioName.toUpperCase())} (${escapeHtml(simMeta.strategy)})` : ''}
            </div>
            <div class="card-subtitle">
              Pesquise rapidamente pelo ID do paciente ou filtre por classificação de risco e status de atendimento
              ${outOfSync ? ' • <strong>Nota: há alterações na agenda acima ainda não executadas</strong>' : ''}
            </div>
          </div>
          <span class="status-badge status-info" id="patients-result-count-badge">
            ${formatInteger(filteredCount)} de ${formatInteger(totalCount)} pacientes
          </span>
        </div>

        <div class="card-body">
          <div class="form-row-3" style="margin-bottom:1rem;">
            <div class="form-group">
              <label class="form-label" for="search-patient-id">Buscar Paciente por ID</label>
              <input
                id="search-patient-id"
                type="search"
                class="form-control mono"
                placeholder="Digite o ID (ex.: C019, N001, P001)..."
                value="${escapeHtml(state.patientsSearchQuery)}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="filter-patient-risk">Filtrar por Risco</label>
              <select id="filter-patient-risk" class="form-control">
                <option value="TODOS" ${state.patientsRiskFilter === 'TODOS' ? 'selected' : ''}>Todos os Riscos</option>
                ${RISKS.map((r) => `<option value="${r}" ${state.patientsRiskFilter === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="filter-patient-status">Filtrar por Status</label>
              <select id="filter-patient-status" class="form-control">
                <option value="TODOS" ${state.patientsStatusFilter === 'TODOS' ? 'selected' : ''}>Todos os Status</option>
                <option value="ATENDIDO" ${state.patientsStatusFilter === 'ATENDIDO' ? 'selected' : ''}>Atendido</option>
                <option value="AGUARDANDO" ${state.patientsStatusFilter === 'AGUARDANDO' ? 'selected' : ''}>Aguardando</option>
                <option value="EM_ATENDIMENTO" ${state.patientsStatusFilter === 'EM_ATENDIMENTO' ? 'selected' : ''}>Em Atendimento</option>
              </select>
            </div>
          </div>

          <div id="returned-patients-table-host"></div>
        </div>
      </div>

      <!-- Detalhes Técnicos (JSON de Envio) em Área Expansível Discreta -->
      <details class="expandable-card">
        <summary class="expandable-summary">
          <span>Detalhes Técnicos: Visualizar JSON de Requisição (Contrato 1.0.0)</span>
          <span class="text-small text-muted">Expandir / recolher ▾</span>
        </summary>
        <div style="padding:1rem 1.35rem; background:#1E293B; color:#E2E8F0; max-height:300px; overflow:auto;">
          <pre class="mono" style="font-size:0.78rem;">${escapeHtml(payloadPreview)}</pre>
        </div>
      </details>
    </div>
  `;

  // Preencher inicialmente a tabela de pacientes retornados
  updateReturnedPatientsTableOnly(container);

  // Handler: Adicionar paciente
  container.querySelector('#form-add-patient')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const patientId = container.querySelector('#pat-input-id').value.trim();
    const risk = container.querySelector('#pat-input-risk').value;
    const timestamp = container.querySelector('#pat-input-time').value.trim();
    const durationRaw = container.querySelector('#pat-input-duration').value.trim();
    const duration = durationRaw === '' ? NaN : Number(durationRaw);

    if (!patientId || patientId.length > 100) {
      setAlert({
        type: 'error',
        title: 'Identificador inválido',
        message: 'Informe um ID de paciente entre 1 e 100 caracteres, sem espaços nas extremidades.',
      });
      return;
    }
    if (!isValidTimestamp(timestamp)) {
      setAlert({
        type: 'error',
        title: 'Horário de chegada inválido',
        message: 'Use o formato HH:MM (ex.: 08:00, 14:35, 24:10).',
      });
      return;
    }
    if (!Number.isInteger(duration) || duration <= 0) {
      setAlert({
        type: 'error',
        title: 'Duração inválida',
        message: 'A duração prevista do atendimento deve ser um número inteiro maior que zero.',
      });
      return;
    }
    const duplicate = (getState().draftEvents || []).some(
      (ev) =>
        ev.type === 'CHEGADA_PACIENTE' &&
        String(ev.patient_id).trim().toUpperCase() === patientId.toUpperCase()
    );
    if (duplicate) {
      setAlert({
        type: 'error',
        title: 'Paciente duplicado',
        message: `Já existe um evento de chegada para o paciente "${patientId}" na lista atual.`,
      });
      return;
    }

    setState((prev) => ({
      draftModifiedManually: true,
      draftEvents: [
        ...prev.draftEvents,
        {
          timestamp,
          type: 'CHEGADA_PACIENTE',
          patient_id: patientId,
          risk,
          duration,
        },
      ],
    }));

    setAlert({
      type: 'success',
      title: `Paciente ${patientId} incluído na agenda`,
      message: `Chegada às ${timestamp} (${risk}, duração ${duration} min). Clique em "Executar Simulação Agora" para recalcular os resultados.`,
    });
  });

  // Handler: Adicionar evento de médico
  container.querySelector('#form-add-resource-event')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const type = container.querySelector('#res-input-type').value;
    const resourceId = container.querySelector('#res-input-id').value;
    const timestamp = container.querySelector('#res-input-time').value.trim();

    if (!isValidTimestamp(timestamp)) {
      setAlert({
        type: 'error',
        title: 'Horário inválido',
        message: 'Use o formato HH:MM (ex.: 08:10, 09:00).',
      });
      return;
    }

    setState((prev) => ({
      draftModifiedManually: true,
      draftEvents: [
        ...prev.draftEvents,
        {
          timestamp,
          type,
          resource_id: resourceId,
        },
      ],
    }));

    setAlert({
      type: 'info',
      title: `Evento de escala médica adicionado`,
      message: `Recurso ${resourceId} programado para ${timestamp}.`,
    });
  });

  // Handler: Remover evento individual usando originalIndex preservado
  container.querySelectorAll('[data-remove-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.getAttribute('data-remove-event'), 10);
      setState((prev) => ({
        draftModifiedManually: true,
        draftEvents: prev.draftEvents.filter((_, i) => i !== idx),
      }));
    });
  });

  // Handler: Limpar eventos / Recarregar cenário / Executar
  container.querySelector('#btn-pat-clear-events')?.addEventListener('click', () => {
    setState({ draftEvents: [], draftModifiedManually: true });
  });

  container.querySelector('#btn-pat-reload-scenario')?.addEventListener('click', () => {
    loadScenarioIntoDraft(state.activeScenarioName || 'crise');
  });

  container.querySelector('#btn-pat-execute')?.addEventListener('click', () => {
    executeSimulationOnApi({ navigateToDashboard: false });
  });

  // Filtros seletivos (usando scope: 'filter-patients' para preservar 100% do foco e cursor!)
  container.querySelector('#search-patient-id')?.addEventListener('input', (e) => {
    setState({ patientsSearchQuery: e.target.value }, { scope: 'filter-patients' });
  });

  container.querySelector('#filter-patient-risk')?.addEventListener('change', (e) => {
    setState({ patientsRiskFilter: e.target.value }, { scope: 'filter-patients' });
  });

  container.querySelector('#filter-patient-status')?.addEventListener('change', (e) => {
    setState({ patientsStatusFilter: e.target.value }, { scope: 'filter-patients' });
  });
}
