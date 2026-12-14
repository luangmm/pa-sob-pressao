/**
 * Tela B: Central de Simulação
 * Apresenta seleção clara dos cenários (Normal, Sobrecarga e Crise), escolha de estratégia,
 * parâmetros principais (médicos e alpha) e seção expansível para prioridades-base e limites.
 * Preserva o foco durante a edição usando atualizações de escopo 'draft-config'.
 */

import { getState, setState, isDraftOutOfSyncWithSimulation } from '../state.js';
import { STRATEGY_META, DEFAULT_CONFIG_FALLBACK } from '../config.js';
import { navigateTo } from '../router.js';
import {
  loadScenarioIntoDraft,
  executeSimulationOnApi,
  executeComparisonOnApi,
  loadScenarioFromOfficialExamples,
} from '../simulation.js';
import {
  escapeHtml,
  formatDecimal,
  formatInteger,
  formatPercent,
  renderRiskBadge,
} from '../utils.js';

const RISKS = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];

/**
 * Atualiza apenas os rótulos e dicas dependentes do rascunho sem recriar os inputs em foco.
 */
export function updateScenariosDraftIndicators(container) {
  const state = getState();
  const cfg = state.draftConfig || DEFAULT_CONFIG_FALLBACK.defaults;
  const numDocs = Number(cfg.number_of_doctors);
  const docsValid = Number.isInteger(numDocs) && numDocs >= 1 && numDocs <= 100;

  const doctorInput = container.querySelector('#input-num-doctors');
  if (doctorInput) {
    doctorInput.classList.toggle('input-invalid', !docsValid);
  }
  const doctorHint = container.querySelector('#hint-doctor-ids');
  if (doctorHint) {
    if (docsValid) {
      doctorHint.className = 'form-hint';
      doctorHint.textContent = `Equipes geradas: MEDICO_01 até MEDICO_${String(numDocs).padStart(2, '0')}`;
    } else {
      doctorHint.className = 'field-error-text';
      doctorHint.textContent = 'Informe um número inteiro entre 1 e 100 (sem decimais).';
    }
  }

  const alphaInput = container.querySelector('#input-alpha');
  const alphaVal = Number(cfg.alpha);
  const alphaValid = cfg.alpha !== '' && Number.isFinite(alphaVal) && alphaVal >= 0;
  if (alphaInput) {
    alphaInput.classList.toggle('input-invalid', !alphaValid);
  }
  const alphaHint = container.querySelector('#hint-alpha-error');
  if (alphaHint) {
    alphaHint.textContent = alphaValid ? '' : 'Informe um valor numérico maior ou igual a 0.';
  }

  const syncHost = container.querySelector('#scenarios-sync-notice');
  if (syncHost) {
    const outOfSync = isDraftOutOfSyncWithSimulation(state);
    if (outOfSync && state.lastSimulationResult) {
      syncHost.innerHTML = `
        <div class="sync-notice-bar">
          <div>As configurações foram alteradas. Execute uma nova simulação para atualizar os resultados.</div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-scen-sync-run">Executar Agora</button>
        </div>
      `;
      syncHost.querySelector('#btn-scen-sync-run')?.addEventListener('click', () => {
        executeSimulationOnApi({ navigateToDashboard: false });
      });
    } else {
      syncHost.innerHTML = '';
    }
  }
}

export function renderScenariosPage(container) {
  const state = getState();
  const scenarios = state.scenariosList || [];
  const cfg = state.draftConfig || DEFAULT_CONFIG_FALLBACK.defaults;
  const currentStrategy = state.draftStrategy || 'PRIORIDADE';
  const eventsCount = (state.draftEvents || []).length;
  const arrivalCount = (state.draftEvents || []).filter((e) => e.type === 'CHEGADA_PACIENTE').length;
  const resourceEventCount = eventsCount - arrivalCount;

  const scenarioCardsHtml = scenarios
    .map((sc) => {
      const isSelected = state.activeScenarioName === sc.name;
      return `
        <button type="button" class="scenario-option ${isSelected ? 'selected' : ''}" data-select-scenario="${escapeHtml(sc.name)}">
          <div class="scenario-option-header">
            <span>Cenário ${escapeHtml(sc.name.toUpperCase())}</span>
            <span class="status-badge ${sc.name === 'crise' ? 'status-danger' : sc.name === 'sobrecarga' ? 'status-warn' : 'status-ok'}">
              ${formatInteger(sc.patient_count)} pacientes
            </span>
          </div>
          <p>${escapeHtml(sc.description)}</p>
          <div class="text-small text-muted" style="margin-top:auto; padding-top:0.35rem;">
            Configuração base: <strong>${formatInteger(sc.number_of_doctors)} médicos</strong>
          </div>
        </button>
      `;
    })
    .join('');

  const priorityInputsHtml = RISKS.map(
    (risk) => `
      <tr>
        <td>${renderRiskBadge(risk)}</td>
        <td>
          <input
            type="number"
            step="1"
            min="0"
            class="form-control mono input-base-priority"
            data-risk="${risk}"
            value="${cfg.base_priorities?.[risk] ?? 0}"
          />
        </td>
        <td>
          <input
            type="number"
            step="1"
            min="0"
            class="form-control mono input-wait-limit"
            data-risk="${risk}"
            value="${cfg.wait_limits?.[risk] ?? 0}"
          />
        </td>
      </tr>
    `
  ).join('');

  const lastResult = state.lastSimulationResult;
  const lastMeta = state.lastSimulationMeta;
  const outOfSync = isDraftOutOfSyncWithSimulation(state);

  const resultPreviewHtml = lastResult
    ? `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">
              Último Resultado Processado: Cenário ${escapeHtml((lastMeta?.scenarioName || 'personalizado').toUpperCase())} (${escapeHtml(lastResult.strategy)})
            </div>
            <div class="card-subtitle">
              Origem: ${escapeHtml(lastMeta?.sourceLabel || 'API')} • Término às ${escapeHtml(lastResult.final_timestamp)} (${formatInteger(lastResult.final_minute)} min)
              ${outOfSync ? ' • <strong>Atenção: parâmetros acima foram alterados após esta execução</strong>' : ''}
            </div>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="btn-scen-view-dash">Ver no Dashboard</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-scen-view-queue">Reproduzir Fila</button>
          </div>
        </div>
        <div class="card-body">
          <div class="kpi-grid-primary" style="margin-bottom:0;">
            <div class="kpi-card">
              <span class="kpi-label">Recebidos / Atendidos</span>
              <div class="kpi-value">${formatInteger(lastResult.metrics.total_received)} / ${formatInteger(lastResult.metrics.total_treated)}</div>
              <div class="kpi-meta">Aguardando: ${formatInteger(lastResult.metrics.total_waiting)}</div>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Espera Média Geral</span>
              <div class="kpi-value">${formatDecimal(lastResult.metrics.average_wait_minutes, 2)} <small style="font-size:0.85rem;">min</small></div>
              <div class="kpi-meta">Maior espera: ${formatInteger(lastResult.metrics.max_wait_minutes)} min</div>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Espera Média (Vermelhos)</span>
              <div class="kpi-value">${formatDecimal(lastResult.metrics.by_risk?.VERMELHO?.average_wait_minutes ?? 0, 2)} <small style="font-size:0.85rem;">min</small></div>
              <div class="kpi-meta">Pacientes vermelhos: ${formatInteger(lastResult.metrics.by_risk?.VERMELHO?.received ?? 0)}</div>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">Acima do Limite</span>
              <div class="kpi-value">${formatInteger(lastResult.metrics.exceeded_wait_count)} (${formatPercent(lastResult.metrics.exceeded_wait_percentage, 1)})</div>
              <div class="kpi-meta">Status: ${lastResult.completed ? 'Concluída' : 'Fila Pendente'}</div>
            </div>
          </div>
        </div>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="view-animate stack-lg">
      <div class="page-header" style="margin-bottom:0.1rem;">
        <div class="page-header-info">
          <h3>Central de Simulação</h3>
          <p>Escolha o cenário de carga, defina a estratégia de atendimento e execute ou compare as políticas.</p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-outline btn-sm" id="btn-scen-edit-events">
            Editar Eventos (${formatInteger(eventsCount)})
          </button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-scen-reset-defaults">
            Restaurar Padrões
          </button>
        </div>
      </div>

      <!-- 1. Escolha do Cenário -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">1. Cenário de Atendimento</div>
            <div class="card-subtitle">Selecionar um cenário carrega seus pacientes e eventos de disponibilidade médica</div>
          </div>
          <span class="status-badge status-info">
            Configuração em edição: ${escapeHtml((state.activeScenarioName || 'crise').toUpperCase())} (${formatInteger(arrivalCount)} pacientes, ${formatInteger(resourceEventCount)} eventos de médico)
          </span>
        </div>
        <div class="card-body">
          <div class="scenario-cards">
            ${scenarioCardsHtml}
          </div>
        </div>
      </div>

      <!-- 2. Estratégia e Capacidade Médica -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">2. Estratégia de Fila e Equipe Médica</div>
            <div class="card-subtitle">Defina como a fila seleciona o próximo paciente e quantos médicos estão escalados</div>
          </div>
        </div>
        <div class="card-body stack-md">
          <div class="form-group">
            <label class="form-label">Política de Atendimento</label>
            <div class="strategy-toggle">
              ${['PRIORIDADE', 'FIFO']
                .map((stKey) => {
                  const meta = STRATEGY_META[stKey];
                  return `
                    <button type="button" class="strategy-btn ${currentStrategy === stKey ? 'active' : ''}" data-select-strategy="${stKey}">
                      <strong>${escapeHtml(meta.title)}</strong>
                      <span>${escapeHtml(meta.subtitle)}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="input-num-doctors">
                <span>Quantidade de Médicos</span>
                <span class="form-hint">1 a 100 médicos</span>
              </label>
              <input
                id="input-num-doctors"
                type="number"
                min="1"
                max="100"
                step="1"
                class="form-control mono"
                value="${cfg.number_of_doctors}"
              />
              <span class="form-hint" id="hint-doctor-ids">
                Equipes geradas: MEDICO_01 até MEDICO_${String(cfg.number_of_doctors || 2).padStart(2, '0')}
              </span>
            </div>

            <div class="form-group">
              <label class="form-label" for="input-alpha">
                <span>Fator de Envelhecimento (Alpha)</span>
                <span class="form-hint">Pontos de prioridade por minuto</span>
              </label>
              <input
                id="input-alpha"
                type="number"
                min="0"
                step="0.1"
                class="form-control mono"
                value="${cfg.alpha}"
              />
              <span class="form-hint">Cálculo na prioridade: <code>prioridade_base + alpha × minutos_espera</code></span>
              <span class="field-error-text" id="hint-alpha-error"></span>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. Ajustes Avançados em Seção Expansível -->
      <details class="expandable-card">
        <summary class="expandable-summary">
          <span>Ajustes Avançados: Prioridades-Base e Limites de Espera por Risco</span>
          <span class="text-small text-muted">Clique para expandir / recolher ▾</span>
        </summary>
        <div class="card-body" style="padding:0; border-top:1px solid var(--border-color);">
          <div style="padding:0.85rem 1.25rem; background:var(--bg-surface-subtle); font-size:0.8rem; color:var(--text-muted);">
            As prioridades-base devem ser não crescentes de Vermelho até Azul. Como <code>alpha</code> é global, ele mantém constante a diferença entre pacientes que já aguardam juntos, atuando na disputa com chegadas posteriores.
          </div>
          <div class="table-container" style="border:none; border-radius:0;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Classificação de Risco</th>
                  <th>Prioridade-Base Inicial</th>
                  <th>Limite Máximo de Espera (min)</th>
                </tr>
              </thead>
              <tbody>
                ${priorityInputsHtml}
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <!-- Barra Principal de Execução -->
      <div class="hero-context-banner" style="margin-bottom:0;">
        <div>
          <h3>Executar Simulação (${escapeHtml((state.activeScenarioName || 'crise').toUpperCase())})</h3>
          <p>${formatInteger(eventsCount)} eventos preparados • Estratégia ativa: <strong>${escapeHtml(currentStrategy)}</strong></p>
        </div>
        <div style="display:flex; gap:0.65rem; flex-wrap:wrap;">
          <button type="button" class="btn btn-white btn-sm" id="btn-scen-load-official">
            Carregar Exemplo Oficial
          </button>
          <button type="button" class="btn btn-secondary btn-lg" id="btn-scen-compare">
            Comparar FIFO × PRIORIDADE
          </button>
          <button type="button" class="btn btn-white btn-lg" id="btn-scen-run">
            ▶ Iniciar Simulação
          </button>
        </div>
      </div>

      <div id="scenarios-sync-notice"></div>

      ${resultPreviewHtml}
    </div>
  `;

  updateScenariosDraftIndicators(container);

  // Eventos de seleção de cenário
  container.querySelectorAll('[data-select-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.getAttribute('data-select-scenario');
      loadScenarioIntoDraft(name);
    });
  });

  // Eventos de seleção de estratégia
  container.querySelectorAll('[data-select-strategy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const strategy = btn.getAttribute('data-select-strategy');
      setState({ draftStrategy: strategy, draftModifiedManually: true });
    });
  });

  const parseStrictNumericInput = (rawValue) => {
    const trimmed = String(rawValue ?? '').trim();
    if (trimmed === '') return '';
    return Number(trimmed.replace(',', '.'));
  };

  // Alteração de número de médicos e alpha (sem conversão silenciosa via parseInt/parseFloat)
  container.querySelector('#input-num-doctors')?.addEventListener('input', (e) => {
    const parsed = parseStrictNumericInput(e.target.value);
    setState(
      (prev) => ({
        draftModifiedManually: true,
        draftConfig: {
          ...prev.draftConfig,
          number_of_doctors: parsed,
        },
      }),
      { scope: 'draft-config' }
    );
  });

  container.querySelector('#input-alpha')?.addEventListener('input', (e) => {
    const parsed = parseStrictNumericInput(e.target.value);
    setState(
      (prev) => ({
        draftModifiedManually: true,
        draftConfig: {
          ...prev.draftConfig,
          alpha: parsed,
        },
      }),
      { scope: 'draft-config' }
    );
  });

  // Alteração de base_priorities e wait_limits sem re-renderizar a página
  container.querySelectorAll('.input-base-priority').forEach((input) => {
    input.addEventListener('input', () => {
      const risk = input.getAttribute('data-risk');
      const val = parseStrictNumericInput(input.value);
      input.classList.toggle('input-invalid', val === '' || !Number.isFinite(val) || val < 0);
      setState(
        (prev) => ({
          draftModifiedManually: true,
          draftConfig: {
            ...prev.draftConfig,
            base_priorities: {
              ...prev.draftConfig.base_priorities,
              [risk]: val,
            },
          },
        }),
        { scope: 'draft-config' }
      );
    });
  });

  container.querySelectorAll('.input-wait-limit').forEach((input) => {
    input.addEventListener('input', () => {
      const risk = input.getAttribute('data-risk');
      const val = parseStrictNumericInput(input.value);
      input.classList.toggle('input-invalid', val === '' || !Number.isFinite(val) || val < 0);
      setState(
        (prev) => ({
          draftModifiedManually: true,
          draftConfig: {
            ...prev.draftConfig,
            wait_limits: {
              ...prev.draftConfig.wait_limits,
              [risk]: val,
            },
          },
        }),
        { scope: 'draft-config' }
      );
    });
  });

  // Botões de ação
  container.querySelector('#btn-scen-edit-events')?.addEventListener('click', () => {
    navigateTo('patients');
  });

  container.querySelector('#btn-scen-reset-defaults')?.addEventListener('click', () => {
    const defaults = getState().apiConfig?.defaults || DEFAULT_CONFIG_FALLBACK.defaults;
    setState({
      draftConfig: structuredClone(defaults),
      draftModifiedManually: false,
    });
  });

  container.querySelector('#btn-scen-run')?.addEventListener('click', () => {
    executeSimulationOnApi({ navigateToDashboard: false });
  });

  container.querySelector('#btn-scen-compare')?.addEventListener('click', () => {
    executeComparisonOnApi({ navigateToComparison: true });
  });

  container.querySelector('#btn-scen-load-official')?.addEventListener('click', () => {
    loadScenarioFromOfficialExamples(state.activeScenarioName || 'crise', { onlyDraft: false });
  });

  container.querySelector('#btn-scen-view-dash')?.addEventListener('click', () => {
    navigateTo('dashboard');
  });

  container.querySelector('#btn-scen-view-queue')?.addEventListener('click', () => {
    navigateTo('queue');
  });
}
