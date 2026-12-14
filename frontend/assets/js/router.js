/**
 * Roteador SPA simples e leve para alternância entre as 7 telas do sistema.
 */

import { getState, setState } from './state.js';
import { stopPlaybackTimer } from './playback.js';

export const ROUTES = {
  dashboard: {
    id: 'dashboard',
    title: 'Dashboard Operacional',
    subtitle: 'Indicadores gerais, gráficos por classificação de risco e evolução da fila',
  },
  scenarios: {
    id: 'scenarios',
    title: 'Central de Simulação',
    subtitle: 'Seleção de cenários (Normal, Sobrecarga, Crise), estratégia e configuração de médicos/alpha',
  },
  patients: {
    id: 'patients',
    title: 'Eventos & Pacientes',
    subtitle: 'Preparação da agenda de chegadas, bloqueio de recursos e pesquisa de pacientes por ID',
  },
  queue: {
    id: 'queue',
    title: 'Fila & Reprodução Temporal',
    subtitle: 'Acompanhamento passo a passo do histórico de eventos, fila de espera e equipe médica',
  },
  comparison: {
    id: 'comparison',
    title: 'Comparação FIFO × PRIORIDADE',
    subtitle: 'Análise comparativa lado a lado sobre os mesmos eventos e recursos médicos',
  },
  reports: {
    id: 'reports',
    title: 'Relatórios & Histórico',
    subtitle: 'Ranking de espera, histórico completo de eventos e exportação em JSON / CSV',
  },
  fundamentals: {
    id: 'fundamentals',
    title: 'Fundamentos Técnicos',
    subtitle: 'Estruturas de dados, prioridade dinâmica, fluxo de eventos e complexidade computacional',
  },
};

export function navigateTo(routeId) {
  const validRoute = ROUTES[routeId] ? routeId : 'dashboard';
  if (getState().currentRoute !== validRoute) {
    if (validRoute !== 'queue') {
      stopPlaybackTimer();
    }
    setState({ currentRoute: validRoute });
    window.location.hash = validRoute;
  }
}

export function initRouter() {
  const handleHashChange = () => {
    const rawHash = (window.location.hash || '').replace(/^#\/?/, '').trim();
    if (rawHash && ROUTES[rawHash] && getState().currentRoute !== rawHash) {
      if (rawHash !== 'queue') {
        stopPlaybackTimer();
      }
      setState({ currentRoute: rawHash });
    }
  };

  window.addEventListener('hashchange', handleHashChange);
  handleHashChange();
}
