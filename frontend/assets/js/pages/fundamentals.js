/**
 * Tela de Fundamentos Técnicos (Estrutura de Dados — Engenharia da Computação).
 * Consome exclusivamente os dados centralizados em assets/js/fundamentals-data.js.
 */

import {
  FUNDAMENTALS_SECTIONS,
  EVENT_FLOW_STEPS,
  COMPLEXITY_TABLE_ROWS,
} from '../fundamentals-data.js';
import { escapeHtml, renderRiskBadge } from '../utils.js';

export function renderFundamentalsPage(container) {
  const { fifo, heap, dictionary, aging } = FUNDAMENTALS_SECTIONS;

  const fifoVisualHtml = fifo.exampleQueue
    .map(
      (item, idx) => `
      <div class="queue-patient-chip" style="min-width:165px;">
        <div style="width:26px; height:26px; border-radius:50%; background:var(--bg-app); border:1px solid var(--border-strong); display:flex; align-items:center; justify-content:center; font-weight:700; font-size:0.75rem;" class="mono">
          ${idx + 1}º
        </div>
        <div>
          <strong class="mono">${escapeHtml(item.id)}</strong>
          <div style="margin-top:2px;">${renderRiskBadge(item.risk)}</div>
        </div>
      </div>
    `
    )
    .join('');

  const flowStepsHtml = EVENT_FLOW_STEPS.map(
    (s) => `
      <div class="flow-step-card">
        <div class="flow-step-number">${escapeHtml(s.step)}</div>
        <div class="flow-step-title">${escapeHtml(s.title)}</div>
        <p class="flow-step-detail">${escapeHtml(s.detail)}</p>
      </div>
    `
  ).join('');

  const complexityRowsHtml = COMPLEXITY_TABLE_ROWS.map(
    (row) => `
      <tr>
        <td class="font-semibold">${escapeHtml(row.operation)}</td>
        <td>${escapeHtml(row.structure)}</td>
        <td class="mono font-bold" style="color:var(--secondary);">${escapeHtml(row.cost)}</td>
        <td class="text-muted">${escapeHtml(row.notes)}</td>
      </tr>
    `
  ).join('');

  container.innerHTML = `
    <div class="view-animate stack-lg">
      <div class="hero-context-banner" style="margin-bottom:0;">
        <div>
          <h3>Fundamentos Técnicos — Estrutura de Dados</h3>
          <p>Síntese das estruturas, algoritmos e complexidades reais implementadas no motor de simulação.</p>
        </div>
        <div class="hero-pill-group">
          <span class="hero-pill">Engenharia da Computação</span>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:0;">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">${escapeHtml(fifo.title)}</div>
              <div class="card-subtitle">${escapeHtml(fifo.complexities)}</div>
            </div>
          </div>
          <div class="card-body stack-md">
            <p><strong>O que é:</strong> ${escapeHtml(fifo.whatIs)}</p>
            <p><strong>Como funciona:</strong> ${escapeHtml(fifo.howItWorks)}</p>
            <p><strong>Onde é usada:</strong> ${escapeHtml(fifo.whereUsed)}</p>
            <div>
              <span class="text-small text-muted" style="display:block; margin-bottom:0.45rem;">Exemplo visual de chegada simultânea às 08:00 (ordem FIFO):</span>
              <div class="queue-visual-list">${fifoVisualHtml}</div>
            </div>
            <p class="text-small"><strong>Vantagens:</strong> ${escapeHtml(fifo.advantages.join(' '))}</p>
            <p class="text-small"><strong>Limitação:</strong> ${escapeHtml(fifo.limitations.join(' '))}</p>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">${escapeHtml(heap.title)}</div>
              <div class="card-subtitle">Seleção por maior pontuação de urgência</div>
            </div>
          </div>
          <div class="card-body stack-md">
            <p><strong>O que é:</strong> ${escapeHtml(heap.whatIs)}</p>
            <p><strong>Como auxilia a seleção:</strong> ${escapeHtml(heap.howItWorks)}</p>
            <p><strong>Implementação atual no backend:</strong> ${escapeHtml(heap.backendDetail)}</p>
            <div class="queue-visual-list" aria-label="Cinco heaps independentes por risco">
              ${['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'].map((risk) => `
                <div class="queue-patient-chip" style="flex-direction:column;align-items:flex-start;min-width:120px;">
                  ${renderRiskBadge(risk)}
                  <strong class="mono text-small">Raiz (chegada, ID)</strong>
                  <span class="text-small text-muted">↓ Demais nós do risco</span>
                </div>`).join('')}
            </div>
            <p class="text-small text-muted">As até cinco raízes disputam pela chave (-score, chegada, ID) no relógio atual. Retira-se a raiz vencedora somente de seu heap. Este esquema representa as estruturas, sem dados de pacientes.</p>
            <p><strong>Influência da gravidade:</strong> ${escapeHtml(heap.severityEffect)}</p>
            <p class="text-small"><strong>Complexidade real:</strong> ${escapeHtml(heap.complexities)}</p>
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:0;">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">${escapeHtml(dictionary.title)}</div>
              <div class="card-subtitle">Indexação direta de pacientes e médicos</div>
            </div>
          </div>
          <div class="card-body stack-md">
            <p><strong>Conceito:</strong> ${escapeHtml(dictionary.whatIs)}</p>
            <p><strong>No projeto:</strong> ${escapeHtml(dictionary.howItWorks)}</p>
            <p><strong>Busca linear vs. busca por chave:</strong> ${escapeHtml(dictionary.comparisonWithLinear)}</p>
            <p class="text-small"><strong>Complexidade:</strong> ${escapeHtml(dictionary.complexities)}</p>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">${escapeHtml(aging.title)}</div>
              <div class="card-subtitle">Fórmula de pontuação e limites do aging</div>
            </div>
          </div>
          <div class="card-body stack-md">
            <p><strong>Significado:</strong> ${escapeHtml(aging.whatIs)}</p>
            <div style="padding:0.65rem 0.9rem; background:var(--primary-subtle); border:1px solid var(--primary-light); border-radius:var(--radius-sm);">
              <strong class="mono" style="color:var(--secondary); font-size:0.86rem;">${escapeHtml(aging.formula)}</strong>
            </div>
            <p><strong>Starvation:</strong> ${escapeHtml(aging.starvation)}</p>
            <p><strong>Parâmetro alpha:</strong> ${escapeHtml(aging.alphaMeaning)}</p>
            <p class="text-small"><strong>Limitações:</strong> ${escapeHtml(aging.limitations)}</p>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Processamento Cronológico de Eventos</div>
            <div class="card-subtitle">Ciclo completo desde a chegada do paciente até a liberação do médico</div>
          </div>
        </div>
        <div class="card-body">
          <div class="flow-steps-grid">
            ${flowStepsHtml}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Complexidade Computacional Real das Operações</div>
            <div class="card-subtitle">P pacientes, E eventos externos, D ≤ 100 médicos, R = 5 riscos, Q pacientes na fila e Qᵣ no heap de um risco</div>
          </div>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-container" style="border:none; border-radius:0;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Operação</th>
                  <th>Estrutura de Dados</th>
                  <th>Complexidade</th>
                  <th>Observação Técnica</th>
                </tr>
              </thead>
              <tbody>
                ${complexityRowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}
