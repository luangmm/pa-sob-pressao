/**
 * Gerador de gráficos vetoriais (SVG puro, responsivo e sem dependências externas).
 * Redesenho alinhado à paleta turquesa/aqua (#20C7BC, #23CDE2, #146E70) mantendo as cores
 * semânticas dos cinco níveis de classificação de risco.
 */

import { RISK_META } from './config.js';
import { escapeHtml, formatDecimal, formatInteger } from './utils.js';

const RISKS = ['VERMELHO', 'LARANJA', 'AMARELO', 'VERDE', 'AZUL'];

/**
 * 1. Gráfico de Distribuição por Classificação de Risco (Recebidos x Atendidos)
 */
export function renderRiskDistributionChart(byRisk) {
  if (!byRisk) {
    return '<div class="text-muted text-center" style="padding:2rem;">Sem dados de risco disponíveis.</div>';
  }

  const counts = RISKS.map((r) => ({
    risk: r,
    meta: RISK_META[r],
    received: byRisk[r]?.received ?? 0,
    treated: byRisk[r]?.treated ?? 0,
  }));

  const totalReceived = counts.reduce((acc, item) => acc + item.received, 0);
  const maxVal = Math.max(1, ...counts.map((c) => c.received));

  const width = 560;
  const height = 240;
  const padLeft = 92;
  const padRight = 96;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const rowH = plotH / counts.length;

  const barsSvg = counts
    .map((item, idx) => {
      const yCenter = padTop + idx * rowH + rowH / 2;
      const barH = 16;
      const barW = Math.max(0, (item.received / maxVal) * plotW);
      const treatedW = Math.max(0, (item.treated / maxVal) * plotW);
      const pct = totalReceived > 0 ? ((item.received / totalReceived) * 100).toFixed(1) : '0.0';

      return `
        <g transform="translate(0, ${yCenter})">
          <text x="${padLeft - 12}" y="4" text-anchor="end" font-size="12" font-weight="600" fill="#263238">
            ${escapeHtml(item.meta.shortLabel)}
          </text>
          <rect x="${padLeft}" y="${-barH / 2}" width="${plotW}" height="${barH}" rx="8" fill="#F1F5F5" />
          <rect x="${padLeft}" y="${-barH / 2}" width="${barW}" height="${barH}" rx="8" fill="${item.meta.color}" opacity="0.25" />
          <rect x="${padLeft}" y="${-barH / 2}" width="${treatedW}" height="${barH}" rx="8" fill="${item.meta.color}" />
          <text x="${padLeft + plotW + 10}" y="4" font-size="11.5" font-weight="600" fill="#263238">
            ${item.treated}/${item.received} <tspan fill="#546E7A" font-weight="400">(${pct}%)</tspan>
          </text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Distribuição de pacientes por classificação de risco">
      ${barsSvg}
      <text x="${padLeft}" y="${height - 6}" font-size="11" fill="#546E7A">
        Barra preenchida: pacientes atendidos • Barra clara: total recebido no risco
      </text>
    </svg>
  `;
}

/**
 * 2. Gráfico de Evolução do Tamanho da Fila em Degraus (Step Line Chart)
 * Usa `minute` numérico no eixo X e `timestamp` nos rótulos conforme API_CONTRACT.md.
 */
export function renderQueueStepChart(timeline, eventHistory = []) {
  const points = Array.isArray(timeline) && timeline.length > 0 ? timeline : [];

  if (points.length === 0) {
    return '<div class="text-muted text-center" style="padding:2rem;">Sem eventos na linha do tempo.</div>';
  }

  const width = 620;
  const height = 250;
  const padLeft = 44;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minMinute = points[0].minute;
  const maxMinute = Math.max(minMinute + 1, points[points.length - 1].minute);

  const maxQueueTimeline = Math.max(...points.map((p) => p.queue_size), 0);
  const maxQueueHistory =
    Array.isArray(eventHistory) && eventHistory.length
      ? Math.max(...eventHistory.map((e) => e.queue_size), 0)
      : 0;
  const maxY = Math.max(4, maxQueueTimeline, maxQueueHistory);

  const xScale = (min) => padLeft + ((min - minMinute) / (maxMinute - minMinute)) * plotW;
  const yScale = (val) => padTop + plotH - (val / maxY) * plotH;

  let stepPath = '';
  let areaPath = '';
  points.forEach((pt, idx) => {
    const x = xScale(pt.minute);
    const y = yScale(pt.queue_size);
    if (idx === 0) {
      stepPath += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      areaPath += `M ${x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
    } else {
      const prevY = yScale(points[idx - 1].queue_size);
      stepPath += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
      areaPath += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    if (idx === points.length - 1) {
      areaPath += ` L ${x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;
    }
  });

  const yTicks = 4;
  let gridSvg = '';
  for (let i = 0; i <= yTicks; i += 1) {
    const val = Math.round((maxY / yTicks) * i);
    const y = yScale(val);
    gridSvg += `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#E7ECEC" stroke-dasharray="4 4" />
      <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#546E7A">${val}</text>
    `;
  }

  const labelIndices = new Set([0, Math.floor(points.length / 2), points.length - 1]);
  if (points.length <= 7) {
    points.forEach((_, i) => labelIndices.add(i));
  }

  const xLabelsSvg = Array.from(labelIndices)
    .map((idx) => {
      const pt = points[idx];
      if (!pt) return '';
      const x = xScale(pt.minute);
      return `
        <line x1="${x.toFixed(1)}" y1="${padTop + plotH}" x2="${x.toFixed(1)}" y2="${padTop + plotH + 5}" stroke="#CBD5D6" />
        <text x="${x.toFixed(1)}" y="${padTop + plotH + 18}" text-anchor="middle" font-size="11" fill="#546E7A">${escapeHtml(pt.timestamp)}</text>
      `;
    })
    .join('');

  const dotsSvg = points
    .map((pt) => {
      const x = xScale(pt.minute);
      const y = yScale(pt.queue_size);
      return `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="#20C7BC" stroke="#ffffff" stroke-width="2">
          <title>${escapeHtml(pt.timestamp)} (${pt.minute} min) — Fila após alocação: ${pt.queue_size} | Médicos ocupados: ${pt.busy_resources}</title>
        </circle>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Evolução do tamanho da fila em degraus">
      <defs>
        <linearGradient id="queueAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#20C7BC" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#23CDE2" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridSvg}
      <path d="${areaPath}" fill="url(#queueAreaGrad)" />
      <path d="${stepPath}" fill="none" stroke="#20C7BC" stroke-width="2.5" stroke-linejoin="round" />
      ${dotsSvg}
      ${xLabelsSvg}
      <text x="${width - padRight}" y="15" text-anchor="end" font-size="11" fill="#546E7A">
        Pico após despacho: ${maxQueueTimeline} pac. • Pico instantâneo no lote: ${maxQueueHistory} pac.
      </text>
    </svg>
  `;
}

/**
 * 3. Gráfico de Tempo Médio de Espera por Risco vs. Limite Máximo Configurado
 */
export function renderWaitByRiskChart(byRisk) {
  if (!byRisk) {
    return '<div class="text-muted text-center" style="padding:2rem;">Sem dados de espera por risco.</div>';
  }

  const items = RISKS.map((r) => ({
    risk: r,
    meta: RISK_META[r],
    avgWait: byRisk[r]?.average_wait_minutes ?? 0,
    maxWait: byRisk[r]?.max_wait_minutes ?? 0,
    limit: byRisk[r]?.wait_limit_minutes ?? 0,
    received: byRisk[r]?.received ?? 0,
  }));

  const maxMetric = Math.max(10, ...items.map((i) => Math.max(i.avgWait, i.maxWait, i.limit)));

  const width = 560;
  const height = 250;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 26;
  const padBottom = 44;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const colW = plotW / items.length;
  const yScale = (v) => padTop + plotH - (v / maxMetric) * plotH;

  let gridSvg = '';
  for (let i = 0; i <= 4; i += 1) {
    const val = Math.round((maxMetric / 4) * i);
    const y = yScale(val);
    gridSvg += `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#E7ECEC" stroke-dasharray="4 4" />
      <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#546E7A">${val}m</text>
    `;
  }

  const colsSvg = items
    .map((item, idx) => {
      const xCenter = padLeft + idx * colW + colW / 2;
      const barW = 28;
      const avgY = yScale(item.avgWait);
      const avgH = Math.max(3, padTop + plotH - avgY);
      const limitY = yScale(item.limit);

      return `
        <g>
          <rect x="${(xCenter - barW / 2).toFixed(1)}" y="${avgY.toFixed(1)}" width="${barW}" height="${avgH.toFixed(1)}" rx="6" fill="${item.meta.color}" opacity="${item.received > 0 ? '0.88' : '0.2'}">
            <title>${escapeHtml(item.meta.shortLabel)}: Média ${formatDecimal(item.avgWait, 2)} min | Máx ${item.maxWait} min | Limite ${item.limit} min</title>
          </rect>
          <line x1="${(xCenter - barW / 2 - 6).toFixed(1)}" y1="${limitY.toFixed(1)}" x2="${(xCenter + barW / 2 + 6).toFixed(1)}" y2="${limitY.toFixed(1)}" stroke="#146E70" stroke-width="2" stroke-dasharray="3 2" />
          <text x="${xCenter.toFixed(1)}" y="${(avgY - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#263238">
            ${item.received > 0 ? `${formatDecimal(item.avgWait, 1)}m` : '—'}
          </text>
          <text x="${xCenter.toFixed(1)}" y="${padTop + plotH + 17}" text-anchor="middle" font-size="11" font-weight="600" fill="#263238">
            ${escapeHtml(item.meta.shortLabel)}
          </text>
          <text x="${xCenter.toFixed(1)}" y="${padTop + plotH + 31}" text-anchor="middle" font-size="10" fill="#546E7A">
            Lim: ${formatInteger(item.limit)}m
          </text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Tempo médio de espera por risco e limites">
      ${gridSvg}
      ${colsSvg}
      <text x="${width - padRight}" y="15" text-anchor="end" font-size="11" fill="#546E7A">
        Linha tracejada: limite alvo configurado por risco
      </text>
    </svg>
  `;
}

/**
 * 4. Gráfico Comparativo FIFO vs PRIORIDADE (Tempo médio de espera por classificação de risco)
 */
export function renderComparisonRiskChart(fifoByRisk, prioByRisk) {
  if (!fifoByRisk || !prioByRisk) {
    return '<div class="text-muted text-center" style="padding:2rem;">Sem dados comparativos por risco.</div>';
  }

  const rows = RISKS.map((r) => ({
    risk: r,
    meta: RISK_META[r],
    fifoAvg: fifoByRisk[r]?.average_wait_minutes ?? 0,
    prioAvg: prioByRisk[r]?.average_wait_minutes ?? 0,
    received: fifoByRisk[r]?.received ?? 0,
  }));

  const maxVal = Math.max(10, ...rows.map((r) => Math.max(r.fifoAvg, r.prioAvg)));
  const width = 640;
  const height = 265;
  const padLeft = 50;
  const padRight = 24;
  const padTop = 32;
  const padBottom = 44;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const groupW = plotW / rows.length;
  const yScale = (v) => padTop + plotH - (v / maxVal) * plotH;

  let gridSvg = '';
  for (let i = 0; i <= 4; i += 1) {
    const val = Math.round((maxVal / 4) * i);
    const y = yScale(val);
    gridSvg += `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#E7ECEC" stroke-dasharray="4 4" />
      <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#546E7A">${val}m</text>
    `;
  }

  const barsSvg = rows
    .map((row, idx) => {
      const xCenter = padLeft + idx * groupW + groupW / 2;
      const barW = 22;
      const fifoY = yScale(row.fifoAvg);
      const fifoH = Math.max(3, padTop + plotH - fifoY);
      const prioY = yScale(row.prioAvg);
      const prioH = Math.max(3, padTop + plotH - prioY);

      return `
        <g>
          <rect x="${(xCenter - barW - 3).toFixed(1)}" y="${fifoY.toFixed(1)}" width="${barW}" height="${fifoH.toFixed(1)}" rx="5" fill="#90A4AE">
            <title>FIFO (${escapeHtml(row.meta.shortLabel)}): ${formatDecimal(row.fifoAvg, 2)} min</title>
          </rect>
          <text x="${(xCenter - barW / 2 - 3).toFixed(1)}" y="${(fifoY - 5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="#546E7A">
            ${row.received > 0 ? formatDecimal(row.fifoAvg, 1) : '—'}
          </text>

          <rect x="${(xCenter + 3).toFixed(1)}" y="${prioY.toFixed(1)}" width="${barW}" height="${prioH.toFixed(1)}" rx="5" fill="#20C7BC">
            <title>PRIORIDADE (${escapeHtml(row.meta.shortLabel)}): ${formatDecimal(row.prioAvg, 2)} min</title>
          </rect>
          <text x="${(xCenter + barW / 2 + 3).toFixed(1)}" y="${(prioY - 5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#146E70">
            ${row.received > 0 ? formatDecimal(row.prioAvg, 1) : '—'}
          </text>

          <text x="${xCenter.toFixed(1)}" y="${padTop + plotH + 18}" text-anchor="middle" font-size="11" font-weight="600" fill="#263238">
            ${escapeHtml(row.meta.shortLabel)}
          </text>
          <text x="${xCenter.toFixed(1)}" y="${padTop + plotH + 31}" text-anchor="middle" font-size="10" fill="#546E7A">
            ${row.received} pac.
          </text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Comparação FIFO vs PRIORIDADE por classificação de risco">
      ${gridSvg}
      ${barsSvg}
      <g transform="translate(${padLeft}, 14)">
        <rect x="0" y="-9" width="12" height="10" rx="3" fill="#90A4AE" />
        <text x="17" y="0" font-size="11" font-weight="600" fill="#546E7A">FIFO (Ordem de Chegada)</text>
        <rect x="180" y="-9" width="12" height="10" rx="3" fill="#20C7BC" />
        <text x="197" y="0" font-size="11" font-weight="600" fill="#146E70">PRIORIDADE (Risco + Tempo de Espera)</text>
      </g>
    </svg>
  `;
}
