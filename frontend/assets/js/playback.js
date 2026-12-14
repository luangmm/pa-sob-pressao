/**
 * Reprodução temporal passo a passo baseada exclusivamente em event_history, timeline,
 * patients, resources e waiting_queue retornados pelo backend.
 *
 * Fidelidade aos dados da API:
 * - Não implementa um segundo motor de simulação nem recalcula chaves de heap no frontend.
 * - Em FIFO, a ordem de espera em qualquer instante é estritamente a ordem de chegada (arrival_minute, id).
 * - Em PRIORIDADE, sabemos exatamente quais pacientes estão aguardando em cada passo (chegaram e ainda
 *   não iniciaram atendimento), quem é chamado no evento INICIO_ATENDIMENTO e qual é a waiting_queue
 *   final exportada pelo backend. Nos passos intermediários de PRIORIDADE, os pacientes em espera são
 *   listados por horário de chegada e ID, sinalizando quem será chamado no despacho do minuto atual e
 *   informando explicitamente que a ordenação interna instantânea do heap pertence ao motor Python.
 */

import { generateDoctorIds } from './utils.js';

let playbackTimer = null;
let playbackState = {
  stepIndex: 0,
  isPlaying: false,
  speedMs: 800,
};

const playbackListeners = new Set();
let currentMaxStepsGetter = null;

export function getPlaybackState() {
  return playbackState;
}

export function subscribePlayback(fn) {
  playbackListeners.add(fn);
  return () => playbackListeners.delete(fn);
}

function notifyPlayback() {
  for (const fn of playbackListeners) {
    try {
      fn(playbackState);
    } catch (e) {
      console.error(e);
    }
  }
}

export function stopPlaybackTimer({ notify = false } = {}) {
  if (playbackTimer) {
    clearInterval(playbackTimer);
    playbackTimer = null;
  }
  if (playbackState.isPlaying) {
    playbackState = { ...playbackState, isPlaying: false };
    if (notify) {
      notifyPlayback();
    }
  }
}

export function resetPlayback(totalSteps = 0, { jumpToEnd = false } = {}) {
  stopPlaybackTimer();
  const target = jumpToEnd ? Math.max(0, parseInt(totalSteps, 10) || 0) : 0;
  playbackState = {
    ...playbackState,
    stepIndex: target,
    isPlaying: false,
  };
  notifyPlayback();
}

export function setPlaybackStep(stepIndex, maxSteps) {
  const limit = Math.max(0, parseInt(maxSteps, 10) || 0);
  const clamped = Math.max(0, Math.min(limit, parseInt(stepIndex, 10) || 0));
  playbackState = {
    ...playbackState,
    stepIndex: clamped,
  };
  notifyPlayback();
}

export function setPlaybackSpeed(speedMs) {
  const val = parseInt(speedMs, 10) || 800;
  playbackState = {
    ...playbackState,
    speedMs: val,
  };
  if (playbackState.isPlaying && typeof currentMaxStepsGetter === 'function') {
    startPlaybackTimer(currentMaxStepsGetter);
  } else {
    notifyPlayback();
  }
}

export function startPlaybackTimer(getMaxSteps) {
  currentMaxStepsGetter = getMaxSteps;
  if (playbackTimer) {
    clearInterval(playbackTimer);
  }
  const maxSteps = Math.max(0, getMaxSteps() || 0);
  if (playbackState.stepIndex >= maxSteps && maxSteps > 0) {
    playbackState = { ...playbackState, stepIndex: 0 };
  }
  playbackState = { ...playbackState, isPlaying: true };
  notifyPlayback();

  playbackTimer = setInterval(() => {
    const total = Math.max(0, getMaxSteps() || 0);
    if (playbackState.stepIndex < total) {
      playbackState = {
        ...playbackState,
        stepIndex: playbackState.stepIndex + 1,
      };
      notifyPlayback();
    } else {
      stopPlaybackTimer();
      notifyPlayback();
    }
  }, playbackState.speedMs);
}

/**
 * Reconstrói o retrato exato após `stepIndex` eventos de `simulationResult.event_history`,
 * sem inventar estados intermediários não sustentados pelos dados retornados.
 */
export function buildSnapshotAtStep(simulationResult, stepIndex) {
  if (!simulationResult) return null;

  const history = Array.isArray(simulationResult.event_history)
    ? [...simulationResult.event_history].sort((a, b) => a.sequence - b.sequence)
    : [];

  const totalSteps = history.length;
  const clampedStep = Math.max(0, Math.min(totalSteps, stepIndex));
  const processedEvents = history.slice(0, clampedStep);
  const remainingEvents = history.slice(clampedStep);
  const currentEvent = clampedStep > 0 ? processedEvents[clampedStep - 1] : null;

  const patientsById = new Map((simulationResult.patients || []).map((p) => [p.id, p]));

  const numDoctors =
    simulationResult.config?.number_of_doctors || simulationResult.resources?.length || 2;
  const doctorIds = generateDoctorIds(numDoctors);
  const doctorsMap = new Map(
    doctorIds.map((id) => [
      id,
      {
        id,
        accepts_patients: true,
        patient_id: null,
        status: 'DISPONÍVEL',
      },
    ])
  );

  const waitingIdsSet = new Set();
  const inServiceMap = new Map();
  const treatedIdsSet = new Set();

  for (const ev of processedEvents) {
    if (ev.type === 'CHEGADA_PACIENTE' && ev.patient_id) {
      waitingIdsSet.add(ev.patient_id);
    } else if (ev.type === 'INICIO_ATENDIMENTO' && ev.patient_id) {
      waitingIdsSet.delete(ev.patient_id);
      inServiceMap.set(ev.patient_id, ev.resource_id);
      const doc = doctorsMap.get(ev.resource_id);
      if (doc) {
        doc.patient_id = ev.patient_id;
      }
    } else if (ev.type === 'FIM_ATENDIMENTO' && ev.patient_id) {
      inServiceMap.delete(ev.patient_id);
      treatedIdsSet.add(ev.patient_id);
      const doc = doctorsMap.get(ev.resource_id);
      if (doc && doc.patient_id === ev.patient_id) {
        doc.patient_id = null;
      }
    } else if (ev.type === 'RECURSO_INDISPONIVEL' && ev.resource_id) {
      const doc = doctorsMap.get(ev.resource_id);
      if (doc) {
        doc.accepts_patients = false;
      }
    } else if (ev.type === 'RECURSO_DISPONIVEL' && ev.resource_id) {
      const doc = doctorsMap.get(ev.resource_id);
      if (doc) {
        doc.accepts_patients = true;
      }
    }
  }

  const doctorsList = Array.from(doctorsMap.values()).map((doc) => {
    let status = 'DISPONÍVEL';
    if (doc.patient_id !== null) {
      status = 'OCUPADO';
    } else if (!doc.accepts_patients) {
      status = 'INDISPONÍVEL';
    }
    return {
      ...doc,
      status,
      patient: doc.patient_id ? patientsById.get(doc.patient_id) || null : null,
    };
  });

  const currentMinute = currentEvent
    ? currentEvent.minute
    : history.length > 0
      ? history[0].minute
      : 0;
  const currentTimestamp = currentEvent
    ? currentEvent.timestamp
    : history.length > 0
      ? history[0].timestamp
      : '00:00';

  // Identificar o próximo paciente que efetivamente inicia atendimento no histórico a partir deste ponto
  const nextStartEvent = remainingEvents.find((ev) => ev.type === 'INICIO_ATENDIMENTO');
  const nextCalledPatientId = nextStartEvent?.patient_id || null;

  // Ordenação segura da fila:
  // - Ao final da simulação (clampedStep === totalSteps), waiting_queue traz a ordem exata da API.
  // - Em FIFO, a ordem de chegada (arrival_minute, id) é sempre a ordem exata da fila.
  // - Em passos intermediários de PRIORIDADE, listamos os pacientes confirmados em espera por ordem de chegada (arrival_minute, id)
  //   e destacamos qual deles é selecionado no próximo evento INICIO_ATENDIMENTO registrado pelo backend.
  const isFinalStep = clampedStep === totalSteps;
  const isExactQueueOrder = isFinalStep || simulationResult.strategy === 'FIFO';

  let waitingIdsOrdered = Array.from(waitingIdsSet);
  if (isFinalStep && Array.isArray(simulationResult.waiting_queue) && simulationResult.waiting_queue.length > 0) {
    waitingIdsOrdered = [...simulationResult.waiting_queue];
  } else {
    waitingIdsOrdered.sort((idA, idB) => {
      const pA = patientsById.get(idA);
      const pB = patientsById.get(idB);
      const minA = pA?.arrival_minute ?? 0;
      const minB = pB?.arrival_minute ?? 0;
      if (minA !== minB) return minA - minB;
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });
  }

  const waitingPatients = waitingIdsOrdered.map((pid, idx) => {
    const p = patientsById.get(pid) || {
      id: pid,
      risk: 'VERDE',
      arrival_minute: currentMinute,
      arrival_timestamp: currentTimestamp,
      duration_minutes: 0,
    };
    const elapsedWait = Math.max(0, currentMinute - (p.arrival_minute ?? currentMinute));
    return {
      ...p,
      orderPosition: idx + 1,
      currentWaitMinutes: elapsedWait,
      isNextDispatched: pid === nextCalledPatientId,
    };
  });

  const inServicePatients = Array.from(inServiceMap.entries()).map(([pid, resId]) => {
    const p = patientsById.get(pid) || { id: pid };
    return {
      ...p,
      activeResourceId: resId,
    };
  });

  const matchingTimelineItem =
    (simulationResult.timeline || []).find((item) => item.minute === currentMinute) || null;

  return {
    stepIndex: clampedStep,
    totalSteps,
    currentEvent,
    currentMinute,
    currentTimestamp,
    queueSize: waitingPatients.length,
    receivedCount: waitingIdsSet.size + inServiceMap.size + treatedIdsSet.size,
    inServiceCount: inServicePatients.length,
    treatedCount: treatedIdsSet.size,
    waitingPatients,
    inServicePatients,
    doctorsList,
    processedEvents,
    matchingTimelineItem,
    isExactQueueOrder,
    nextCalledPatientId,
  };
}
