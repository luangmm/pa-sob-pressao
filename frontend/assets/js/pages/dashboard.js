/**
 * Tela A: Dashboard Operacional
 * Prioriza os 4 indicadores principais (Recebidos, Atendidos, Tempo Médio de Espera e Aguardando),
 * exibe os indicadores complementares em faixa secundária limpa e identifica com precisão a
 * simulação de origem (diferenciando rascunho editado, execução na API e exemplo carregado).
 */

import { getState, isDraftOutOfSyncWithSimulation } from '../state.js';
import { navigateTo } from '../router.js';
import {
  executeSimulationOnApi,
  loadScenarioFromOfficialExamples,
} from '../simulation.js';
import {
  renderRiskDistributionChart,
  renderQueueStepChart,
  renderWaitByRiskChart,
} from '../charts.js';
import {
  escapeHtml,
  formatDecimal,
  formatInteger,
  formatPercent,
  formatNullableText,
  renderRiskBadge,
  renderResourceStatusBadge,
} from '../utils.js';

const RISKS = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];

export function renderDashboardPage(container) {
  const state = getState();
  const result = state.lastSimulationResult;
  const meta = state.lastSimulationMeta;

  if (!result) {
    const activeScen = (state.activeScenarioName || 'crise').toUpperCase();
    container.innerHTML = `
      <div class="view-animate">
        <div class="hero-context-banner">
          <div>
            <h3>Painel de Controle do Pronto Atendimento</h3>
            <p>Cenário selecionado no rascunho: <strong>${escapeHtml(activeScen)}</strong> (${formatInteger((state.draftEvents || []).length)} eventos configurados)</p>
          </div>
          <div class="hero-pill-group">
            <span class="hero-pill">Estratégia: ${escapeHtml(state.draftStrategy || 'PRIORIDADE')}</span>
            <span class="hero-pill">${formatInteger(state.draftConfig?.number_of_doctors || 2)} Médicos</span>
          </div>
        </div>

        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
            </svg>
          </div>
          <h4>Nenhuma simulação executada nesta sessão</h4>
          <p>
            Inicie uma simulação com o cenário preparado (<strong>${escapeHtml(activeScen)}</strong>) para visualizar os indicadores de espera, a evolução da fila e o desempenho por classificação de risco.
          </p>
          <div style="display:flex; gap:0.75rem; flex-wrap:wrap; justify-content:center; margin-top:0.35rem;">
            <button type="button" class="btn btn-primary btn-lg" id="btn-dash-run-now">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
              Executar Simulação (${escapeHtml(activeScen)})
            </button>
            <button type="button" class="btn btn-outline btn-lg" id="btn-dash-go-scenarios">
              Ajustar Parâmetros
            </button>
          </div>
          <div style="margin-top:0.85rem; padding-top:0.9rem; border-top:1px solid var(--border-color); width:100%;">
            <span class="text-small text-muted" style="display:block; margin-bottom:0.55rem;">
              Deseja inspecionar resultados oficiais sem iniciar o servidor Python?
            </span>
            <div style="display:flex; gap:0.5rem; justify-content:center; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" data-load-example="normal">Carregar Exemplo: Normal</button>
              <button type="button" class="btn btn-outline btn-sm" data-load-example="sobrecarga">Carregar Exemplo: Sobrecarga</button>
              <button type="button" class="btn btn-outline btn-sm" data-load-example="crise">Carregar Exemplo: Crise</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#btn-dash-run-now')?.addEventListener('click', () => {
      executeSimulationOnApi({ navigateToDashboard: false });
    });

    container.querySelector('#btn-dash-go-scenarios')?.addEventListener('click', () => {
      navigateTo('scenarios');
    });

    container.querySelectorAll('[data-load-example]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = btn.getAttribute('data-load-example');
        loadScenarioFromOfficialExamples(sc, { onlyDraft: false });
      });
    });
    return;
  }

  const m = result.metrics || {};
  const byRisk = m.by_risk || {};
  const statusCompleted = Boolean(result.completed);
  const originScenario = (meta?.scenarioName || 'personalizado').toUpperCase();
  const originSource = meta?.sourceLabel || (state.lastSimulationSource === 'EXEMPLO_OFICIAL' ? 'Exemplo de referência' : 'Simulação no servidor');
  const outOfSync = isDraftOutOfSyncWithSimulation(state);

  const syncWarningHtml = outOfSync
    ? `
      <div class="sync-notice-bar">
        <div>
          <strong>Resultados da execução anterior (${escapeHtml(originScenario)} • ${escapeHtml(result.strategy)}):</strong>
          As configurações foram alteradas. Execute uma nova simulação para atualizar os resultados.
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-dash-sync-run">
          Executar Configuração Atual Agora
        </button>
      </div>
    `
    : '';

  const riskRowsHtml = RISKS.map((r) => {
    const rm = byRisk[r] || {
      received: 0,
      treated: 0,
      average_wait_minutes: 0,
      max_wait_minutes: 0,
      wait_limit_minutes: 0,
      exceeded_wait_count: 0,
      exceeded_wait_percentage: 0,
    };
    const pendingCount = Math.max(0, rm.received - rm.treated);
    return `
      <tr>
        <td>${renderRiskBadge(r)}</td>
        <td class="mono">${formatInteger(rm.received)}</td>
        <td class="mono">${formatInteger(rm.treated)}</td>
        <td class="mono">${formatInteger(pendingCount)}</td>
        <td class="mono font-semibold">${formatDecimal(rm.average_wait_minutes, 2)} min</td>
        <td class="mono">${formatInteger(rm.max_wait_minutes)} min</td>
        <td class="mono">${formatDecimal(rm.wait_limit_minutes, 0)} min</td>
        <td>
          ${
            rm.exceeded_wait_count > 0
              ? `<span class="status-badge status-danger">${formatInteger(rm.exceeded_wait_count)} (${formatPercent(rm.exceeded_wait_percentage, 1)})</span>`
              : `<span class="status-badge status-ok">0 (0,0%)</span>`
          }
        </td>
      </tr>
    `;
  }).join('');

  const resourcesHtml = (result.resources || [])
    .map(
      (res) => `
      <div class="doctor-card ${escapeHtml(res.status.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))}">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong class="mono">${escapeHtml(res.id)}</strong>
          ${renderResourceStatusBadge(res.status)}
        </div>
        <div class="text-small text-muted">
          Novas alocações: <strong>${res.accepts_patients ? 'Habilitado' : 'Bloqueado'}</strong>
        </div>
        <div class="text-small">
          Paciente ao final: <strong>${escapeHtml(formatNullableText(res.patient_id, 'Nenhum (Livre)'))}</strong>
        </div>
      </div>
    `
    )
    .join('');

  container.innerHTML = `
    <div class="view-animate">
      ${syncWarningHtml}

      <!-- Cabeçalho Contextual de Destaque em Gradiente Turquesa/Ciano -->
      <div class="hero-context-banner">
        <div>
          <h3>Resultado Executado: Cenário ${escapeHtml(originScenario)}</h3>
          <p>
            Estratégia <strong>${escapeHtml(result.strategy)}</strong> •
            ${formatInteger(result.config?.number_of_doctors)} médico(s) •
            Alpha ${formatDecimal(result.config?.alpha, 2)} •
            Término às <strong>${escapeHtml(result.final_timestamp)}</strong> (${formatInteger(result.final_minute)} min)
          </p>
        </div>
        <div class="hero-pill-group">
          <span class="hero-pill">Origem: ${escapeHtml(originSource)}</span>
          <button type="button" class="btn btn-white btn-sm" id="btn-dash-open-playback">
            Reproduzir Fila
          </button>
          <button type="button" class="btn btn-white btn-sm" id="btn-dash-rerun">
            Configurar Simulação
          </button>
        </div>
      </div>

      <!-- 4 Indicadores Primários em Destaque -->
      <div class="kpi-grid-primary">
        <div class="kpi-card featured">
          <div class="kpi-top">
            <span class="kpi-label">Pacientes Recebidos</span>
            <span class="kpi-dot"></span>
          </div>
          <div class="kpi-value">${formatInteger(m.total_received)}</div>
          <div class="kpi-meta">Chegadas processadas no período</div>
        </div>

        <div class="kpi-card featured">
          <div class="kpi-top">
            <span class="kpi-label">Pacientes Atendidos</span>
            <span class="kpi-dot" style="background:var(--status-success);"></span>
          </div>
          <div class="kpi-value">${formatInteger(m.total_treated)}</div>
          <div class="kpi-meta">Consultas concluídas até ${escapeHtml(result.final_timestamp)}</div>
        </div>

        <div class="kpi-card featured">
          <div class="kpi-top">
            <span class="kpi-label">Tempo Médio de Espera</span>
            <span class="kpi-dot" style="background:var(--accent-cyan);"></span>
          </div>
          <div class="kpi-value">${formatDecimal(m.average_wait_minutes, 2)} <small style="font-size:0.9rem; font-weight:500;">min</small></div>
          <div class="kpi-meta">Média entre todos os pacientes recebidos</div>
        </div>

        <div class="kpi-card featured">
          <div class="kpi-top">
            <span class="kpi-label">Pacientes Aguardando</span>
            <span class="kpi-dot" style="background:${m.total_waiting > 0 ? 'var(--risk-vermelho)' : 'var(--primary)'};"></span>
          </div>
          <div class="kpi-value">${formatInteger(m.total_waiting)}</div>
          <div class="kpi-meta">Pendentes na fila ao final da agenda</div>
        </div>
      </div>

      <!-- Faixa Secundária com os Indicadores Complementares -->
      <div class="secondary-metrics-strip">
        <div class="secondary-metric-item">
          <span>Maior Tempo de Espera:</span>
          <strong>${formatInteger(m.max_wait_minutes)} min</strong>
        </div>
        <div class="secondary-metric-item">
          <span>Acima do Limite do Risco:</span>
          <strong>${formatInteger(m.exceeded_wait_count)} pac. (${formatPercent(m.exceeded_wait_percentage, 1)})</strong>
        </div>
        <div class="secondary-metric-item">
          <span>Em Atendimento no Encerramento:</span>
          <strong>${formatInteger(m.total_in_service)}</strong>
        </div>
        <div class="secondary-metric-item">
          <span>Status da Simulação:</span>
          <span class="status-badge ${statusCompleted ? 'status-ok' : 'status-warn'}">
            ${statusCompleted ? 'Concluída (Fila Zerada)' : 'Incompleta (Pacientes Aguardando)'}
          </span>
        </div>
      </div>

      <!-- Gráficos Principais -->
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Atendimentos por Classificação de Risco</div>
              <div class="card-subtitle">Pacientes atendidos em relação ao total recebido em cada nível</div>
            </div>
          </div>
          <div class="card-body chart-box">
            ${renderRiskDistributionChart(byRisk)}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Espera Média por Risco vs. Limite Recomendado</div>
              <div class="card-subtitle">Comparação entre o tempo médio aguardado e o teto configurado</div>
            </div>
          </div>
          <div class="card-body chart-box">
            ${renderWaitByRiskChart(byRisk)}
          </div>
        </div>
      </div>

      <div class="card" style="margin-bottom:1.5rem;">
        <div class="card-header">
          <div>
            <div class="card-title">Evolução do Tamanho da Fila</div>
            <div class="card-subtitle">Comportamento em degraus ao longo do tempo de simulação</div>
          </div>
          <span class="status-badge status-info">${formatInteger((result.timeline || []).length)} instantes registrados</span>
        </div>
        <div class="card-body chart-box">
          ${renderQueueStepChart(result.timeline, result.event_history)}
        </div>
      </div>

      <!-- Recursos Finais e Tabela por Classificação -->
      <div class="grid-sidebar-layout">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Situação Final dos Médicos</div>
              <div class="card-subtitle">Estado das equipes às ${escapeHtml(result.final_timestamp)}</div>
            </div>
          </div>
          <div class="card-body">
            <div class="stack-md">
              ${resourcesHtml || '<p class="text-muted">Nenhum médico registrado.</p>'}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Indicadores Detalhados por Classificação de Risco</div>
              <div class="card-subtitle">Resumo consolidado de chegada, atendimento e espera</div>
            </div>
          </div>
          <div class="card-body" style="padding:0;">
            <div class="table-container" style="border:none; border-radius:0;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Risco</th>
                    <th>Recebidos</th>
                    <th>Atendidos</th>
                    <th>Aguardando</th>
                    <th>Espera Média</th>
                    <th>Maior Espera</th>
                    <th>Limite</th>
                    <th>Acima do Limite</th>
                  </tr>
                </thead>
                <tbody>
                  ${riskRowsHtml}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#btn-dash-sync-run')?.addEventListener('click', () => {
    executeSimulationOnApi({ navigateToDashboard: false });
  });

  container.querySelector('#btn-dash-open-playback')?.addEventListener('click', () => {
    navigateTo('queue');
  });

  container.querySelector('#btn-dash-rerun')?.addEventListener('click', () => {
    navigateTo('scenarios');
  });
}
