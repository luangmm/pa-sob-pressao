/**
 * Telas D & E: Visualização da Fila e Reprodução Cronológica da Simulação
 * Apresenta visualmente os pacientes aguardando, pacientes em atendimento, estado dos médicos,
 * horário atual e evento processado, respeitando rigorosamente os limites de reconstrução da API.
 */

import { getState, isDraftOutOfSyncWithSimulation } from '../state.js';
import { navigateTo } from '../router.js';
import {
  executeSimulationOnApi,
  loadScenarioFromOfficialExamples,
} from '../simulation.js';
import {
  getPlaybackState,
  resetPlayback,
  setPlaybackStep,
  setPlaybackSpeed,
  startPlaybackTimer,
  stopPlaybackTimer,
  buildSnapshotAtStep,
} from '../playback.js';
import {
  escapeHtml,
  formatInteger,
  renderRiskBadge,
  renderResourceStatusBadge,
  renderEventTypeBadge,
} from '../utils.js';

export function renderQueuePage(container) {
  const state = getState();
  const result = state.lastSimulationResult;
  const meta = state.lastSimulationMeta;

  if (!result) {
    container.innerHTML = `
      <div class="view-animate">
        <div class="page-header">
          <div class="page-header-info">
            <h3>Fila &amp; Reprodução Temporal</h3>
            <p>Demonstração passo a passo da chegada de pacientes, alocação de médicos e evolução da fila.</p>
          </div>
        </div>
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="5 3 19 12 5 21 5 3"/>
            </svg>
          </div>
          <h4>Execute uma simulação para iniciar a reprodução</h4>
          <p>
            A reprodução reconstrói cada passo cronológico dos atendimentos a partir do histórico de eventos processado pelo backend.
          </p>
          <div style="display:flex; gap:0.75rem; flex-wrap:wrap; justify-content:center;">
            <button type="button" class="btn btn-primary" id="btn-queue-run">Executar Simulação Agora</button>
            <button type="button" class="btn btn-outline" id="btn-queue-load-crise">Carregar Exemplo Oficial: Crise</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#btn-queue-run')?.addEventListener('click', () => {
      executeSimulationOnApi({ navigateToDashboard: false });
    });
    container.querySelector('#btn-queue-load-crise')?.addEventListener('click', () => {
      loadScenarioFromOfficialExamples('crise', { onlyDraft: false });
    });
    return;
  }

  const pb = getPlaybackState();
  const totalSteps = (result.event_history || []).length;
  const clampedStep = Math.max(0, Math.min(totalSteps, pb.stepIndex));
  const snapshot = buildSnapshotAtStep(result, clampedStep);
  const originScenario = (meta?.scenarioName || 'personalizado').toUpperCase();
  const outOfSync = isDraftOutOfSyncWithSimulation(state);

  const busyDocs = snapshot.doctorsList.filter((d) => d.status === 'OCUPADO').length;
  const availDocs = snapshot.doctorsList.filter((d) => d.status === 'DISPONÍVEL').length;
  const unavailDocs = snapshot.doctorsList.filter((d) => d.status === 'INDISPONÍVEL').length;

  const doctorsCardsHtml = snapshot.doctorsList
    .map((doc) => {
      const normClass = doc.status.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const activePat = doc.patient;
      return `
        <div class="doctor-card ${escapeHtml(normClass)}">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong class="mono">${escapeHtml(doc.id)}</strong>
            ${renderResourceStatusBadge(doc.status)}
          </div>
          <div class="text-small text-muted">
            Novas consultas: <strong>${doc.accepts_patients ? 'Disponível na escala' : 'Bloqueado na escala'}</strong>
          </div>
          ${
            activePat
              ? `
              <div style="margin-top:0.3rem; padding:0.55rem 0.7rem; background:#FFFFFF; border-radius:var(--radius-sm); border:1px solid var(--border-color);">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.35rem;">
                  <span class="mono font-bold" style="font-size:0.86rem;">Paciente: ${escapeHtml(activePat.id)}</span>
                  ${renderRiskBadge(activePat.risk)}
                </div>
                <div class="text-small text-muted" style="margin-top:0.2rem;">
                  Chegada: ${escapeHtml(activePat.arrival_timestamp)} • Duração prevista: ${formatInteger(activePat.duration_minutes)} min
                </div>
              </div>
            `
              : `<div class="text-small text-muted" style="margin-top:0.2rem;">Consultório livre neste instante.</div>`
          }
        </div>
      `;
    })
    .join('');

  const waitingQueueHtml =
    snapshot.waitingPatients.length === 0
      ? `<div class="text-muted text-center" style="padding:2.25rem;">Nenhum paciente aguardando na fila neste instante (${escapeHtml(snapshot.currentTimestamp)}).</div>`
      : `
      <div class="queue-visual-list">
        ${snapshot.waitingPatients
          .map(
            (p) => `
            <div class="queue-patient-chip ${p.isNextDispatched ? 'next-dispatched' : ''}">
              <div style="width:30px; height:30px; border-radius:50%; background:var(--bg-app); border:1px solid var(--border-strong); display:flex; align-items:center; justify-content:center; font-weight:700; font-size:0.78rem;" class="mono">
                ${snapshot.isExactQueueOrder ? `${p.orderPosition}º` : '•'}
              </div>
              <div style="flex:1;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
                  <strong class="mono">${escapeHtml(p.id)}</strong>
                  ${renderRiskBadge(p.risk)}
                </div>
                <div class="text-small text-muted" style="margin-top:0.2rem;">
                  Chegada: <span class="mono">${escapeHtml(p.arrival_timestamp)}</span> • Espera: <strong>${formatInteger(p.currentWaitMinutes)} min</strong>
                </div>
                ${
                  p.isNextDispatched
                    ? `<div style="margin-top:0.25rem; font-size:0.72rem; font-weight:600; color:var(--secondary);">→ Próximo chamado para atendimento</div>`
                    : ''
                }
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    `;

  const currentEv = snapshot.currentEvent;
  const currentEventBanner = currentEv
    ? `
      <div class="card" style="margin-bottom:1.25rem; border-left:4px solid var(--primary);">
        <div class="card-body" style="padding:0.95rem 1.35rem; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.75rem;">
          <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <span class="status-badge status-info mono">Evento ${currentEv.sequence} de ${totalSteps}</span>
            <span class="mono font-bold" style="font-size:1.02rem;">${escapeHtml(currentEv.timestamp)} (${currentEv.minute} min)</span>
            ${renderEventTypeBadge(currentEv.type)}
            ${currentEv.patient_id ? `<span>Paciente: <strong class="mono">${escapeHtml(currentEv.patient_id)}</strong></span>` : ''}
            ${currentEv.resource_id ? `<span>Médico: <strong class="mono">${escapeHtml(currentEv.resource_id)}</strong></span>` : ''}
          </div>
          <div class="text-small text-muted">
            Pacientes na fila após este evento: <strong class="mono">${formatInteger(currentEv.queue_size)}</strong>
          </div>
        </div>
      </div>
    `
    : `
      <div class="card" style="margin-bottom:1.25rem;">
        <div class="card-body" style="padding:0.95rem 1.35rem;">
          <span class="text-muted">Início da reprodução (Passo 0 de ${totalSteps}). Use os botões <strong>Reproduzir</strong> ou <strong>+1 Evento</strong> para demonstrar a execução.</span>
        </div>
      </div>
    `;

  const queueOrderSubtitle = snapshot.isExactQueueOrder
    ? result.strategy === 'FIFO'
      ? 'Ordem exata da fila por horário de chegada e identificador (política FIFO)'
      : 'Ordem final exata da fila de espera ao encerramento da simulação'
    : 'Pacientes aguardando neste instante (ordenados por chegada; o próximo paciente chamado está destacado)';

  const recentEventsSlice = snapshot.processedEvents.slice(-6).reverse();
  const recentEventsRows = recentEventsSlice
    .map(
      (ev) => `
      <tr>
        <td class="mono">${ev.sequence}</td>
        <td class="mono font-semibold">${escapeHtml(ev.timestamp)}</td>
        <td>${renderEventTypeBadge(ev.type)}</td>
        <td class="mono font-bold">${escapeHtml(ev.patient_id || '—')}</td>
        <td class="mono">${escapeHtml(ev.resource_id || '—')}</td>
        <td class="mono">${formatInteger(ev.queue_size)}</td>
      </tr>
    `
    )
    .join('');

  container.innerHTML = `
    <div class="view-animate">
      ${
        outOfSync
          ? `<div class="sync-notice-bar">
              <div><strong>Execução anterior (${escapeHtml(originScenario)} • ${escapeHtml(result.strategy)}):</strong> As configurações foram alteradas. Execute uma nova simulação para atualizar os resultados.</div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-queue-sync-run">Executar Agora</button>
            </div>`
          : ''
      }

      <div class="page-header">
        <div class="page-header-info">
          <h3>Fila &amp; Reprodução — Cenário ${escapeHtml(originScenario)} (${escapeHtml(result.strategy)})</h3>
          <p>
            Acompanhe visualmente como os pacientes chegam, aguardam e são alocados aos médicos disponíveis.
          </p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-outline btn-sm" id="btn-queue-go-compare">
            Comparar FIFO × Prioridade
          </button>
        </div>
      </div>

      <!-- Barra de Reprodução em Gradiente Turquesa/Ciano -->
      <div class="playback-bar">
        <div class="clock-display">
          <div class="clock-time" id="pb-clock-time">${escapeHtml(snapshot.currentTimestamp)}</div>
          <div class="clock-meta">
            <span>Relógio da Simulação (${formatInteger(snapshot.currentMinute)} min)</span>
            <strong>Passo ${clampedStep} de ${totalSteps} • ${escapeHtml(result.strategy)}</strong>
          </div>
        </div>

        <div style="flex:1; min-width:200px; max-width:340px;">
          <input
            id="pb-step-slider"
            type="range"
            min="0"
            max="${totalSteps}"
            step="1"
            value="${clampedStep}"
            style="width:100%; accent-color:#FFFFFF; cursor:pointer;"
            aria-label="Selecionar passo da reprodução"
          />
          <div style="display:flex; justify-content:space-between; font-size:0.73rem; color:rgba(255,255,255,0.92); margin-top:2px;">
            <span>Início (0)</span>
            <span>Evento ${clampedStep}/${totalSteps}</span>
            <span>Fim (${escapeHtml(result.final_timestamp)})</span>
          </div>
        </div>

        <div class="playback-controls">
          <button type="button" class="btn-playback primary" id="btn-pb-toggle">
            ${pb.isPlaying ? '⏸ Pausar' : '▶ Reproduzir'}
          </button>
          <button type="button" class="btn-playback" id="btn-pb-prev" ${clampedStep <= 0 ? 'disabled' : ''}>
            ⏮ -1 Evento
          </button>
          <button type="button" class="btn-playback" id="btn-pb-next" ${clampedStep >= totalSteps ? 'disabled' : ''}>
            ⏭ +1 Evento
          </button>
          <button type="button" class="btn-playback" id="btn-pb-restart">
            ↺ Reiniciar
          </button>
          <button type="button" class="btn-playback" id="btn-pb-end">
            ⏭ Fim
          </button>
          <select id="select-pb-speed" class="btn-playback" style="background:rgba(20, 110, 112, 0.45);" aria-label="Velocidade da reprodução">
            <option value="1400" ${pb.speedMs === 1400 ? 'selected' : ''}>0.5x</option>
            <option value="800" ${pb.speedMs === 800 ? 'selected' : ''}>1.0x</option>
            <option value="400" ${pb.speedMs === 400 ? 'selected' : ''}>2.0x</option>
            <option value="180" ${pb.speedMs === 180 ? 'selected' : ''}>4.0x</option>
          </select>
        </div>
      </div>

      ${currentEventBanner}

      <!-- Contadores Instantâneos da Reprodução -->
      <div class="kpi-grid-primary">
        <div class="kpi-card">
          <span class="kpi-label">Aguardando na Fila</span>
          <div class="kpi-value">${formatInteger(snapshot.queueSize)}</div>
          <div class="kpi-meta">No passo ${clampedStep} de ${totalSteps}</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Em Atendimento Agora</span>
          <div class="kpi-value">${formatInteger(snapshot.inServiceCount)}</div>
          <div class="kpi-meta">Consultórios em uso: ${busyDocs}</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Consultas Concluídas</span>
          <div class="kpi-value">${formatInteger(snapshot.treatedCount)}</div>
          <div class="kpi-meta">De ${formatInteger(snapshot.receivedCount)} recebidos até aqui</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Equipe Médica</span>
          <div class="kpi-value" style="font-size:1.25rem;">
            ${availDocs} Livres • ${busyDocs} Ocup. • ${unavailDocs} Indisp.
          </div>
          <div class="kpi-meta">Total configurado: ${snapshot.doctorsList.length} médico(s)</div>
        </div>
      </div>

      <!-- Médicos e Fila Visual -->
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Equipe Médica e Pacientes em Atendimento (${escapeHtml(snapshot.currentTimestamp)})</div>
              <div class="card-subtitle">Indica quais médicos estão livres, em consulta ou indisponíveis</div>
            </div>
          </div>
          <div class="card-body">
            <div class="doctors-grid">
              ${doctorsCardsHtml}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Pacientes Aguardando na Fila (${formatInteger(snapshot.queueSize)})</div>
              <div class="card-subtitle">${escapeHtml(queueOrderSubtitle)}</div>
            </div>
          </div>
          <div class="card-body">
            ${waitingQueueHtml}
          </div>
        </div>
      </div>

      <!-- Últimos Eventos Processados até o Passo Atual -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Últimos Eventos Processados até o Passo ${clampedStep}</div>
            <div class="card-subtitle">Resumo cronológico recente da reprodução</div>
          </div>
        </div>
        <div class="card-body" style="padding:0;">
          ${
            recentEventsSlice.length === 0
              ? '<div class="text-muted text-center" style="padding:1.5rem;">Avance a reprodução para listar os eventos executados.</div>'
              : `
                <div class="table-container" style="border:none; border-radius:0;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Passo</th>
                        <th>Horário</th>
                        <th>Evento</th>
                        <th>Paciente</th>
                        <th>Médico</th>
                        <th>Fila Após Evento</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${recentEventsRows}
                    </tbody>
                  </table>
                </div>
              `
          }
        </div>
        <div class="card-footer">
          <span class="text-small text-muted">
            <strong>Sobre a reprodução:</strong> Toda a simulação é calculada pelo servidor antes da exibição. Os atendimentos em curso e a lista de espera são reconstruídos a partir do histórico cronológico de eventos, destacando quem será chamado no próximo atendimento.
          </span>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#btn-queue-sync-run')?.addEventListener('click', () => {
    executeSimulationOnApi({ navigateToDashboard: false });
  });

  container.querySelector('#btn-pb-toggle')?.addEventListener('click', () => {
    if (getPlaybackState().isPlaying) {
      stopPlaybackTimer();
      renderQueuePage(container);
    } else {
      startPlaybackTimer(() => (getState().lastSimulationResult?.event_history || []).length);
    }
  });

  container.querySelector('#btn-pb-prev')?.addEventListener('click', () => {
    stopPlaybackTimer();
    setPlaybackStep(clampedStep - 1, totalSteps);
  });

  container.querySelector('#btn-pb-next')?.addEventListener('click', () => {
    stopPlaybackTimer();
    setPlaybackStep(clampedStep + 1, totalSteps);
  });

  container.querySelector('#btn-pb-restart')?.addEventListener('click', () => {
    resetPlayback(totalSteps, { jumpToEnd: false });
  });

  container.querySelector('#btn-pb-end')?.addEventListener('click', () => {
    resetPlayback(totalSteps, { jumpToEnd: true });
  });

  container.querySelector('#pb-step-slider')?.addEventListener('input', (e) => {
    stopPlaybackTimer();
    setPlaybackStep(parseInt(e.target.value, 10), totalSteps);
  });

  container.querySelector('#select-pb-speed')?.addEventListener('change', (e) => {
    setPlaybackSpeed(parseInt(e.target.value, 10));
  });

  container.querySelector('#btn-queue-go-compare')?.addEventListener('click', () => {
    navigateTo('comparison');
  });
}
