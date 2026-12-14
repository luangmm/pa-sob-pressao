/**
 * Tela F: Comparação FIFO × PRIORIDADE
 * Exibe dois painéis comparativos com o mesmo padrão visual, gráficos e análise crítica
 * baseada nos resultados reais (identificando claramente o cenário de origem).
 */

import { getState, isDraftOutOfSyncWithComparison } from '../state.js';
import {
  executeComparisonOnApi,
  loadScenarioFromOfficialExamples,
} from '../simulation.js';
import { renderComparisonRiskChart } from '../charts.js';
import {
  escapeHtml,
  formatDecimal,
  formatInteger,
  formatPercent,
  renderRiskBadge,
} from '../utils.js';

const RISKS = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];

function formatPercentChange(baseValue, deltaValue) {
  const base = Number(baseValue);
  const delta = Number(deltaValue);
  if (!Number.isFinite(base) || !Number.isFinite(delta) || Math.abs(base) < 1e-9) {
    return '';
  }
  const pct = (Math.abs(delta) / base) * 100;
  return ` (${formatDecimal(pct, 1)}%)`;
}

function buildComparisonInterpretation(fifo, prio, delta, riskDeltas) {
  const fMetrics = fifo?.metrics || {};
  const pMetrics = prio?.metrics || {};
  const fByRisk = fMetrics.by_risk || {};

  const avgFifo = Number(fMetrics.average_wait_minutes ?? 0);
  const avgPrio = Number(pMetrics.average_wait_minutes ?? 0);
  const avgDelta = Number(delta?.average_wait_minutes ?? (avgPrio - avgFifo));

  const maxFifo = Number(fMetrics.max_wait_minutes ?? 0);
  const maxPrio = Number(pMetrics.max_wait_minutes ?? 0);
  const maxDelta = Number(delta?.max_wait_minutes ?? (maxPrio - maxFifo));

  const excFifo = Number(fMetrics.exceeded_wait_count ?? 0);
  const excPrio = Number(pMetrics.exceeded_wait_count ?? 0);
  const excDelta = Number(delta?.exceeded_wait_count ?? (excPrio - excFifo));

  const treatedDelta = Number(delta?.total_treated ?? ((pMetrics.total_treated ?? 0) - (fMetrics.total_treated ?? 0)));

  const redReceived = Number(fByRisk.VERMELHO?.received ?? 0);
  const redFifo = Number(fByRisk.VERMELHO?.average_wait_minutes ?? 0);
  const redPrio = Number(pMetrics.by_risk?.VERMELHO?.average_wait_minutes ?? 0);
  const redDelta = Number(riskDeltas?.VERMELHO ?? (redPrio - redFifo));

  const greenReceived = Number(fByRisk.VERDE?.received ?? 0);
  const greenFifo = Number(fByRisk.VERDE?.average_wait_minutes ?? 0);
  const greenPrio = Number(pMetrics.by_risk?.VERDE?.average_wait_minutes ?? 0);
  const greenDelta = Number(riskDeltas?.VERDE ?? (greenPrio - greenFifo));

  const points = [];

  const allRiskDeltasZero = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'].every(
    (r) => Math.abs(Number(riskDeltas?.[r] ?? ((pMetrics.by_risk?.[r]?.average_wait_minutes ?? 0) - (fByRisk[r]?.average_wait_minutes ?? 0)))) < 1e-9
  );

  if (
    Math.abs(avgDelta) < 1e-9 &&
    Math.abs(maxDelta) < 1e-9 &&
    excDelta === 0 &&
    treatedDelta === 0 &&
    allRiskDeltasZero
  ) {
    points.push(
      'As duas estratégias produziram exatamente os mesmos indicadores finais nesta execução (mesma espera média, máxima, excedentes e total de atendidos).'
    );
    if (maxFifo === 0) {
      points.push('Nenhum paciente precisou aguardar na fila antes de iniciar o atendimento (espera máxima de 0 min).');
    } else {
      points.push('Os dados agregados coincidiram nas duas políticas para este conjunto específico de chegadas e recursos.');
    }
    return points;
  }

  if (Math.abs(avgDelta) < 1e-9) {
    points.push(`A espera média geral foi igual nas duas políticas (${formatDecimal(avgFifo, 2)} min).`);
  } else if (avgDelta < 0) {
    points.push(
      `A estratégia PRIORIDADE obteve menor espera média geral: ${formatDecimal(avgPrio, 2)} min contra ${formatDecimal(avgFifo, 2)} min da FIFO — redução de ${formatDecimal(Math.abs(avgDelta), 2)} min${formatPercentChange(avgFifo, avgDelta)}.`
    );
  } else {
    points.push(
      `A fila FIFO obteve menor espera média geral: ${formatDecimal(avgFifo, 2)} min contra ${formatDecimal(avgPrio, 2)} min da PRIORIDADE (acréscimo de ${formatDecimal(avgDelta, 2)} min${formatPercentChange(avgFifo, avgDelta)} na média global ao priorizar).`
    );
  }

  const orangeReceived = Number(fByRisk.LARANJA?.received ?? 0);
  const orangeFifo = Number(fByRisk.LARANJA?.average_wait_minutes ?? 0);
  const orangePrio = Number(pMetrics.by_risk?.LARANJA?.average_wait_minutes ?? 0);
  const orangeDelta = Number(riskDeltas?.LARANJA ?? (orangePrio - orangeFifo));

  if (redReceived > 0) {
    if (Math.abs(redDelta) < 1e-9) {
      points.push(`Para pacientes críticos (Vermelho), ambas mantiveram média de ${formatDecimal(redFifo, 2)} min.`);
    } else if (redDelta < 0) {
      points.push(
        `Nos casos críticos (Vermelho), a PRIORIDADE reduziu a espera média de ${formatDecimal(redFifo, 2)} min para ${formatDecimal(redPrio, 2)} min — ganho de ${formatDecimal(Math.abs(redDelta), 2)} min${formatPercentChange(redFifo, redDelta)}.`
      );
    } else {
      points.push(
        `Nos casos críticos (Vermelho), a FIFO teve espera média menor (${formatDecimal(redFifo, 2)} min vs. ${formatDecimal(redPrio, 2)} min).`
      );
    }
  }

  if (Math.abs(maxDelta) < 1e-9) {
    points.push(`A maior espera individual foi idêntica (${formatInteger(maxFifo)} min).`);
  } else if (maxDelta < 0) {
    points.push(`A PRIORIDADE apresentou menor pico de espera máxima (${formatInteger(maxPrio)} min contra ${formatInteger(maxFifo)} min na FIFO).`);
  } else {
    points.push(`A FIFO apresentou menor espera máxima individual (${formatInteger(maxFifo)} min contra ${formatInteger(maxPrio)} min na PRIORIDADE).`);
  }

  if (excDelta === 0) {
    points.push(`Ambas registraram o mesmo número de pacientes acima dos limites de espera (${formatInteger(excFifo)}).`);
  } else if (excDelta < 0) {
    points.push(`A PRIORIDADE manteve menos pacientes acima do limite (${formatInteger(excPrio)} contra ${formatInteger(excFifo)} na FIFO).`);
  } else {
    points.push(`A FIFO manteve menos pacientes acima do limite (${formatInteger(excFifo)} contra ${formatInteger(excPrio)} na PRIORIDADE).`);
  }

  if (redReceived === 0 && orangeReceived > 0) {
    if (Math.abs(orangeDelta) < 1e-9) {
      points.push(`Para pacientes Muito Urgentes (Laranja), ambas mantiveram média de ${formatDecimal(orangeFifo, 2)} min.`);
    } else if (orangeDelta < 0) {
      points.push(
        `Nos casos Muito Urgentes (Laranja), a PRIORIDADE reduziu a espera média de ${formatDecimal(orangeFifo, 2)} min para ${formatDecimal(orangePrio, 2)} min — redução de ${formatDecimal(Math.abs(orangeDelta), 2)} min${formatPercentChange(orangeFifo, orangeDelta)}.`
      );
    } else {
      points.push(
        `Nos casos Muito Urgentes (Laranja), a FIFO teve espera média menor (${formatDecimal(orangeFifo, 2)} min vs. ${formatDecimal(orangePrio, 2)} min).`
      );
    }
  }

  if (greenReceived > 0 && Math.abs(greenDelta) >= 1e-9) {
    if (greenDelta > 0) {
      points.push(
        `Nos atendimentos de menor risco (Verde), a priorização deslocou a espera de ${formatDecimal(greenFifo, 2)} min para ${formatDecimal(greenPrio, 2)} min (+${formatDecimal(greenDelta, 2)} min${formatPercentChange(greenFifo, greenDelta)}).`
      );
    } else {
      points.push(
        `Nos atendimentos de menor risco (Verde), a PRIORIDADE reduziu a espera média em ${formatDecimal(Math.abs(greenDelta), 2)} min.`
      );
    }
  }

  if (treatedDelta === 0) {
    points.push(`A quantidade total de pacientes atendidos foi igual (${formatInteger(pMetrics.total_treated)}).`);
  } else {
    const winner = treatedDelta > 0 ? 'PRIORIDADE' : 'FIFO';
    points.push(`A estratégia ${winner} concluiu ${formatInteger(Math.abs(treatedDelta))} atendimento(s) a mais até o encerramento.`);
  }

  return points;
}

function renderDeltaPill(deltaValue, { lowerIsBetter = true, isDecimal = true, unit = '' } = {}) {
  const num = Number(deltaValue || 0);
  if (Math.abs(num) < 1e-9) {
    return `<span class="delta-pill delta-neutral">0${unit ? ' ' + unit : ''} (Igual)</span>`;
  }
  const formatted = isDecimal ? formatDecimal(Math.abs(num), 2) : formatInteger(Math.abs(num));
  const sign = num > 0 ? '+' : '−';
  const isBetter = lowerIsBetter ? num < 0 : num > 0;
  const cls = isBetter ? 'delta-better' : 'delta-worse';
  return `<span class="delta-pill ${cls}">${sign}${formatted}${unit ? ' ' + unit : ''}</span>`;
}

export function renderComparisonPage(container) {
  const state = getState();
  const cmp = state.lastComparisonResult;
  const meta = state.lastComparisonMeta;

  if (!cmp || !cmp.results?.FIFO || !cmp.results?.PRIORIDADE) {
    const activeScen = (state.activeScenarioName || 'crise').toUpperCase();
    container.innerHTML = `
      <div class="view-animate">
        <div class="page-header">
          <div class="page-header-info">
            <h3>Comparação FIFO × PRIORIDADE</h3>
            <p>Avaliação comparativa utilizando exatamente os mesmos eventos e recursos médicos em ambas as políticas.</p>
          </div>
        </div>

        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
            </svg>
          </div>
          <h4>Nenhuma comparação executada ainda</h4>
          <p>
            Compare as duas estratégias sobre o cenário atual (<strong>${escapeHtml(activeScen)}</strong>) para demonstrar o comportamento da fila FIFO frente à fila de prioridade com aging.
          </p>
          <div style="display:flex; gap:0.75rem; flex-wrap:wrap; justify-content:center;">
            <button type="button" class="btn btn-primary btn-lg" id="btn-cmp-run">
              Comparar Agora (${escapeHtml(activeScen)})
            </button>
          </div>
          <div style="margin-top:0.85rem; padding-top:0.9rem; border-top:1px solid var(--border-color); width:100%;">
            <span class="text-small text-muted" style="display:block; margin-bottom:0.55rem;">
              Ou carregue os resultados comparativos oficiais dos cenários de teste:
            </span>
            <div style="display:flex; gap:0.5rem; justify-content:center; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" data-cmp-example="normal">Comparação: Normal</button>
              <button type="button" class="btn btn-outline btn-sm" data-cmp-example="sobrecarga">Comparação: Sobrecarga</button>
              <button type="button" class="btn btn-outline btn-sm" data-cmp-example="crise">Comparação: Crise</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#btn-cmp-run')?.addEventListener('click', () => {
      executeComparisonOnApi({ navigateToComparison: false });
    });

    container.querySelectorAll('[data-cmp-example]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadScenarioFromOfficialExamples(btn.getAttribute('data-cmp-example'), { onlyDraft: false });
      });
    });
    return;
  }

  const fifo = cmp.results.FIFO;
  const prio = cmp.results.PRIORIDADE;
  const delta = cmp.comparison?.metrics_delta || {};
  const riskDeltas = cmp.comparison?.average_wait_delta_by_risk || {};
  const originScenario = (meta?.scenarioName || 'personalizado').toUpperCase();
  const originSource = meta?.sourceLabel || 'Simulação no servidor';
  const outOfSync = isDraftOutOfSyncWithComparison(state);

  const redDelta = Number(riskDeltas.VERMELHO ?? 0);
  const interpretationPoints = buildComparisonInterpretation(fifo, prio, delta, riskDeltas);

  const riskComparisonRows = RISKS.map((r) => {
    const fRisk = fifo.metrics.by_risk?.[r] || {};
    const pRisk = prio.metrics.by_risk?.[r] || {};
    const dVal = riskDeltas[r] ?? pRisk.average_wait_minutes - fRisk.average_wait_minutes;

    return `
      <tr>
        <td>${renderRiskBadge(r)}</td>
        <td class="mono">${formatInteger(fRisk.received)}</td>
        <td class="mono">${formatDecimal(fRisk.wait_limit_minutes, 0)} min</td>
        <td class="mono font-semibold">${formatDecimal(fRisk.average_wait_minutes, 2)} min</td>
        <td class="mono">${formatInteger(fRisk.max_wait_minutes)} min</td>
        <td class="mono">${formatInteger(fRisk.exceeded_wait_count)} (${formatPercent(fRisk.exceeded_wait_percentage, 1)})</td>
        <td class="mono font-semibold" style="background:var(--primary-subtle);">${formatDecimal(pRisk.average_wait_minutes, 2)} min</td>
        <td class="mono" style="background:var(--primary-subtle);">${formatInteger(pRisk.max_wait_minutes)} min</td>
        <td class="mono" style="background:var(--primary-subtle);">${formatInteger(pRisk.exceeded_wait_count)} (${formatPercent(pRisk.exceeded_wait_percentage, 1)})</td>
        <td>${renderDeltaPill(dVal, { lowerIsBetter: true, isDecimal: true, unit: 'min' })}</td>
      </tr>
    `;
  }).join('');

  container.innerHTML = `
    <div class="view-animate stack-lg">
      ${
        outOfSync
          ? `<div class="sync-notice-bar">
              <div><strong>Comparação anterior (${escapeHtml(originScenario)}):</strong> As configurações foram alteradas. Execute uma nova comparação para atualizar os resultados.</div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-cmp-sync-run">Comparar Agora</button>
            </div>`
          : ''
      }

      <div class="page-header" style="margin-bottom:0.1rem;">
        <div class="page-header-info">
          <h3>Comparação FIFO × PRIORIDADE — Cenário ${escapeHtml(originScenario)}</h3>
          <p>
            Origem: <strong>${escapeHtml(originSource)}</strong> •
            Médicos: <strong>${formatInteger(prio.config?.number_of_doctors)}</strong> •
            Alpha: <strong>${formatDecimal(prio.config?.alpha, 2)}</strong> •
            Diferença calculada como <code>PRIORIDADE − FIFO</code>
          </p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-outline btn-sm" data-cmp-example="normal">Normal</button>
          <button type="button" class="btn btn-outline btn-sm" data-cmp-example="sobrecarga">Sobrecarga</button>
          <button type="button" class="btn btn-outline btn-sm" data-cmp-example="crise">Crise</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-cmp-rerun">
            Executar Comparação
          </button>
        </div>
      </div>

      <!-- Interpretação Objetiva dos Resultados Reais -->
      <div class="alert-banner info" style="margin-bottom:0;">
        <div>
          <strong class="alert-title">Interpretação dos Resultados Observados</strong>
          <ul class="alert-issues-list" style="margin-top:0.35rem;">
            ${interpretationPoints.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('')}
          </ul>
        </div>
      </div>

      <!-- Dois Painéis Comparativos com o Mesmo Padrão Visual -->
      <div class="grid-2" style="margin-bottom:0;">
        <!-- Painel FIFO -->
        <div class="card" style="border-top:4px solid #90A4AE;">
          <div class="card-header">
            <div>
              <div class="card-title">FIFO — Ordem de Chegada</div>
              <div class="card-subtitle">Estrutura em fila (deque) por horário de chegada e ID</div>
            </div>
            <span class="status-badge status-neutral mono">Término: ${escapeHtml(fifo.final_timestamp)}</span>
          </div>
          <div class="card-body stack-md">
            <div class="form-row-2">
              <div class="kpi-card">
                <span class="kpi-label">Espera Média Geral</span>
                <div class="kpi-value">${formatDecimal(fifo.metrics.average_wait_minutes, 2)} <small style="font-size:0.85rem;">min</small></div>
                <div class="kpi-meta">Pacientes críticos (Vermelho): <strong>${formatDecimal(fifo.metrics.by_risk?.VERMELHO?.average_wait_minutes ?? 0, 2)} min</strong></div>
              </div>
              <div class="kpi-card">
                <span class="kpi-label">Espera Máxima</span>
                <div class="kpi-value">${formatInteger(fifo.metrics.max_wait_minutes)} <small style="font-size:0.85rem;">min</small></div>
                <div class="kpi-meta">Máx. críticos (Vermelho): <strong>${formatInteger(fifo.metrics.by_risk?.VERMELHO?.max_wait_minutes ?? 0)} min</strong></div>
              </div>
            </div>

            <div class="form-row-2">
              <div class="kpi-card">
                <span class="kpi-label">Pacientes Atendidos</span>
                <div class="kpi-value">${formatInteger(fifo.metrics.total_treated)} / ${formatInteger(fifo.metrics.total_received)}</div>
                <div class="kpi-meta">Aguardando ao final: ${formatInteger(fifo.metrics.total_waiting)}</div>
              </div>
              <div class="kpi-card">
                <span class="kpi-label">Acima do Limite</span>
                <div class="kpi-value">${formatInteger(fifo.metrics.exceeded_wait_count)} (${formatPercent(fifo.metrics.exceeded_wait_percentage, 1)})</div>
                <div class="kpi-meta">Status: ${fifo.completed ? 'Concluída' : 'Incompleta'}</div>
              </div>
            </div>
          </div>
        </div>

        <!-- Painel PRIORIDADE -->
        <div class="card" style="border-top:4px solid var(--primary);">
          <div class="card-header">
            <div>
              <div class="card-title">PRIORIDADE — Risco e Tempo de Espera</div>
              <div class="card-subtitle">Estrutura em heap com recálculo dinâmico de prioridade</div>
            </div>
            <span class="status-badge status-ok mono">Término: ${escapeHtml(prio.final_timestamp)}</span>
          </div>
          <div class="card-body stack-md">
            <div class="form-row-2">
              <div class="kpi-card featured">
                <span class="kpi-label">Espera Média Geral</span>
                <div class="kpi-value">${formatDecimal(prio.metrics.average_wait_minutes, 2)} <small style="font-size:0.85rem;">min</small></div>
                <div class="kpi-meta">Pacientes críticos (Vermelho): <strong>${formatDecimal(prio.metrics.by_risk?.VERMELHO?.average_wait_minutes ?? 0, 2)} min</strong></div>
              </div>
              <div class="kpi-card featured">
                <span class="kpi-label">Espera Máxima</span>
                <div class="kpi-value">${formatInteger(prio.metrics.max_wait_minutes)} <small style="font-size:0.85rem;">min</small></div>
                <div class="kpi-meta">Máx. críticos (Vermelho): <strong>${formatInteger(prio.metrics.by_risk?.VERMELHO?.max_wait_minutes ?? 0)} min</strong></div>
              </div>
            </div>

            <div class="form-row-2">
              <div class="kpi-card featured">
                <span class="kpi-label">Pacientes Atendidos</span>
                <div class="kpi-value">${formatInteger(prio.metrics.total_treated)} / ${formatInteger(prio.metrics.total_received)}</div>
                <div class="kpi-meta">Aguardando ao final: ${formatInteger(prio.metrics.total_waiting)}</div>
              </div>
              <div class="kpi-card featured">
                <span class="kpi-label">Acima do Limite</span>
                <div class="kpi-value">${formatInteger(prio.metrics.exceeded_wait_count)} (${formatPercent(prio.metrics.exceeded_wait_percentage, 1)})</div>
                <div class="kpi-meta">Status: ${prio.completed ? 'Concluída' : 'Incompleta'}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Resumo das Diferenças Globais (PRIORIDADE - FIFO) -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Diferenças Globais Observadas (PRIORIDADE − FIFO)</div>
            <div class="card-subtitle">Valores negativos em tempos de espera indicam redução pela estratégia de prioridade</div>
          </div>
        </div>
        <div class="card-body">
          <div class="kpi-grid-primary" style="margin-bottom:0;">
            <div class="kpi-card">
              <span class="kpi-label">Diferença na Espera Crítica (Vermelho)</span>
              <div>${renderDeltaPill(redDelta, { lowerIsBetter: true, isDecimal: true, unit: 'min' })}</div>
              <div class="kpi-meta">FIFO: ${formatDecimal(fifo.metrics.by_risk?.VERMELHO?.average_wait_minutes ?? 0, 2)}m → PRIO: ${formatDecimal(prio.metrics.by_risk?.VERMELHO?.average_wait_minutes ?? 0, 2)}m</div>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Diferença na Espera Média Geral</span>
              <div>${renderDeltaPill(delta.average_wait_minutes, { lowerIsBetter: true, isDecimal: true, unit: 'min' })}</div>
              <div class="kpi-meta">FIFO: ${formatDecimal(fifo.metrics.average_wait_minutes, 2)}m → PRIO: ${formatDecimal(prio.metrics.average_wait_minutes, 2)}m</div>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Diferença na Maior Espera</span>
              <div>${renderDeltaPill(delta.max_wait_minutes, { lowerIsBetter: true, isDecimal: false, unit: 'min' })}</div>
              <div class="kpi-meta">FIFO: ${formatInteger(fifo.metrics.max_wait_minutes)}m → PRIO: ${formatInteger(prio.metrics.max_wait_minutes)}m</div>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Diferença Acima do Limite</span>
              <div>${renderDeltaPill(delta.exceeded_wait_count, { lowerIsBetter: true, isDecimal: false, unit: 'pac.' })}</div>
              <div class="kpi-meta">Variação percentual: ${renderDeltaPill(delta.exceeded_wait_percentage, { lowerIsBetter: true, isDecimal: true, unit: '%' })}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Gráfico Comparativo por Risco -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Tempo Médio de Espera por Classificação de Risco (FIFO × PRIORIDADE)</div>
            <div class="card-subtitle">Comparação direta entre as duas políticas em cada nível de gravidade</div>
          </div>
        </div>
        <div class="card-body chart-box">
          ${renderComparisonRiskChart(fifo.metrics.by_risk, prio.metrics.by_risk)}
        </div>
      </div>

      <!-- Tabela Comparativa Completa por Risco -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Comparativo Detalhado por Classificação de Risco</div>
            <div class="card-subtitle">Médias, máximos, pacientes acima do limite e variação por risco</div>
          </div>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-container" style="border:none; border-radius:0;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Risco</th>
                  <th>Recebidos</th>
                  <th>Limite</th>
                  <th>Média (FIFO)</th>
                  <th>Máx (FIFO)</th>
                  <th>Acima Lim. (FIFO)</th>
                  <th style="background:var(--primary-subtle);">Média (PRIO)</th>
                  <th style="background:var(--primary-subtle);">Máx (PRIO)</th>
                  <th style="background:var(--primary-subtle);">Acima Lim. (PRIO)</th>
                  <th>Diferença Média</th>
                </tr>
              </thead>
              <tbody>
                ${riskComparisonRows}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#btn-cmp-sync-run')?.addEventListener('click', () => {
    executeComparisonOnApi({ navigateToComparison: false });
  });

  container.querySelector('#btn-cmp-rerun')?.addEventListener('click', () => {
    executeComparisonOnApi({ navigateToComparison: false });
  });

  container.querySelectorAll('[data-cmp-example]').forEach((btn) => {
    btn.addEventListener('click', () => {
      loadScenarioFromOfficialExamples(btn.getAttribute('data-cmp-example'), { onlyDraft: false });
    });
  });
}
