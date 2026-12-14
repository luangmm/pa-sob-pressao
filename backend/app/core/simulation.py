"""Simulação discreta sem dependências HTTP ou de validação externas."""
from dataclasses import asdict
import heapq
from itertools import islice
from typing import Iterable

from .metrics import calculate_metrics
from .models import (
    MAX_EVENTS, Doctor, EventType, InputEvent, Patient, PatientRegistry, PatientStatus,
    SimulationConfig, SimulationError, Strategy, format_time, parse_time,
)
from .queue_manager import QueueManager


# Todas as mudanças externas do instante são aplicadas antes de despachar.
EVENT_ORDER = {
    EventType.FIM_ATENDIMENTO: 0,
    EventType.RECURSO_INDISPONIVEL: 1,
    EventType.RECURSO_DISPONIVEL: 2,
    EventType.CHEGADA_PACIENTE: 3,
}
AgendaEntry = tuple[int, int, str, int, InputEvent | tuple[int, str]]


def _prepare(
    events: Iterable[InputEvent], config: SimulationConfig | None,
) -> tuple[SimulationConfig, dict[str, int], list[AgendaEntry]]:
    # Cópia e validação: objetos de configuração alterados pelo chamador também são verificados.
    config = SimulationConfig(**asdict(config)) if config is not None else SimulationConfig()
    inputs = list(islice(events, MAX_EVENTS + 1))
    if len(inputs) > MAX_EVENTS:
        raise SimulationError("Máximo de 10000 eventos por execução.")
    doctor_indices = {f"MEDICO_{index + 1:02d}": index for index in range(config.number_of_doctors)}
    agenda: list[AgendaEntry] = []
    seen: set[str] = set()
    for serial, event in enumerate(inputs, start=1):
        if not isinstance(event, InputEvent):
            raise SimulationError("O motor recebe objetos InputEvent.")
        if event.type == EventType.CHEGADA_PACIENTE:
            if event.patient_id in seen:
                raise SimulationError(f"Paciente duplicado: {event.patient_id}.")
            seen.add(event.patient_id)
        elif event.resource_id not in doctor_indices:
            raise SimulationError(f"Recurso inexistente: {event.resource_id}.")
        agenda.append((parse_time(event.timestamp), EVENT_ORDER[event.type],
                       event.patient_id or event.resource_id, serial, event))
    heapq.heapify(agenda)
    return config, doctor_indices, agenda


def simulate(events: Iterable[InputEvent], config: SimulationConfig | None = None,
             strategy: Strategy = Strategy.PRIORIDADE) -> dict:
    config, doctor_indices, agenda = _prepare(events, config)
    return _run(agenda, config, Strategy(strategy), doctor_indices)


def _run(agenda: list[AgendaEntry], config: SimulationConfig, strategy: Strategy,
         doctor_indices: dict[str, int]) -> dict:
    registry = PatientRegistry()
    doctors = [Doctor(doctor_id) for doctor_id in doctor_indices]
    queue = QueueManager(strategy, config)
    serial = len(agenda)

    history: list[dict] = []
    timeline: list[dict] = []
    now = 0
    timestamp = "00:00"
    treated_count = 0
    busy_count = 0
    # Cada bit representa um médico livre e aberto para novas consultas.
    available_mask = (1 << len(doctors)) - 1

    def log(kind: EventType, patient_id: str | None = None, resource_id: str | None = None) -> None:
        history.append({"sequence": len(history) + 1, "timestamp": timestamp,
                        "minute": now, "type": kind.value,
                        "patient_id": patient_id, "resource_id": resource_id,
                        "queue_size": len(queue)})

    while agenda:
        now = agenda[0][0]
        timestamp = format_time(now)
        # Um lote por timestamp. Atendimentos têm duração > 0, logo nenhum
        # término gerado durante o despacho volta para este mesmo instante.
        while agenda and agenda[0][0] == now:
            _, _, _, _, payload = heapq.heappop(agenda)
            if isinstance(payload, tuple):
                doctor_index, patient_id = payload
                doctor = doctors[doctor_index]
                patient = registry.get(patient_id)
                patient.status = PatientStatus.ATENDIDO
                patient.end_minute = now
                doctor.patient_id = None
                busy_count -= 1
                if doctor.accepts_patients:
                    available_mask |= 1 << doctor_index
                treated_count += 1
                log(EventType.FIM_ATENDIMENTO, patient_id, doctor.id)
            elif payload.type == EventType.CHEGADA_PACIENTE:
                patient = Patient(payload.patient_id, now, payload.risk, payload.duration)
                registry.add(patient)
                queue.add(patient)
                log(payload.type, patient.id)
            else:
                doctor_index = doctor_indices[payload.resource_id]
                doctor = doctors[doctor_index]
                # Não há preempção: atendimento em curso termina normalmente.
                doctor.accepts_patients = payload.type == EventType.RECURSO_DISPONIVEL
                if doctor.patient_id is None:
                    doctor_bit = 1 << doctor_index
                    if doctor.accepts_patients:
                        available_mask |= doctor_bit
                    else:
                        available_mask &= ~doctor_bit
                log(payload.type, resource_id=doctor.id)

        while available_mask and queue:
            # O bit menos significativo seleciona o primeiro médico em ordem numérica.
            doctor_bit = available_mask & -available_mask
            available_mask ^= doctor_bit
            doctor_index = doctor_bit.bit_length() - 1
            doctor = doctors[doctor_index]
            patient = queue.pop(now)
            assert patient is not None
            doctor.patient_id = patient.id
            busy_count += 1
            patient.status = PatientStatus.EM_ATENDIMENTO
            patient.start_minute = now
            patient.resource_id = doctor.id
            log(EventType.INICIO_ATENDIMENTO, patient.id, doctor.id)
            serial += 1
            heapq.heappush(agenda, (now + patient.duration, EVENT_ORDER[EventType.FIM_ATENDIMENTO],
                                    doctor.id, serial, (doctor_index, patient.id)))

        available_count = available_mask.bit_count()
        timeline.append({
            "timestamp": timestamp, "minute": now, "queue_size": len(queue),
            "received": len(registry.by_id),
            "treated": treated_count,
            "busy_resources": busy_count,
            "available_resources": available_count,
            "unavailable_resources": len(doctors) - busy_count - available_count,
        })

    # As chegadas são processadas pela agenda em ordem de minuto e ID.
    patients = list(registry.by_id.values())
    return {
        "strategy": strategy.value,
        "config": asdict(config),
        "final_timestamp": timestamp, "final_minute": now,
        "completed": not len(queue),
        "patients": [{
            "id": p.id, "arrival_timestamp": format_time(p.arrival_minute),
            "arrival_minute": p.arrival_minute, "risk": p.risk.value, "status": p.status.value,
            "wait_minutes": p.wait(now), "duration_minutes": p.duration,
            "start_timestamp": format_time(p.start_minute) if p.start_minute is not None else None,
            "start_minute": p.start_minute,
            "end_timestamp": format_time(p.end_minute) if p.end_minute is not None else None,
            "end_minute": p.end_minute, "resource_id": p.resource_id,
        } for p in patients],
        "resources": [{"id": d.id, "status": d.status.value,
                       "accepts_patients": d.accepts_patients, "patient_id": d.patient_id}
                      for d in doctors],
        "waiting_queue": queue.ordered_ids(now), "event_history": history,
        "metrics": calculate_metrics(patients, now, config), "timeline": timeline,
    }


def compare(events: Iterable[InputEvent], config: SimulationConfig | None = None) -> dict:
    config, doctor_indices, agenda = _prepare(events, config)
    fifo = _run(agenda.copy(), config, Strategy.FIFO, doctor_indices)
    priority = _run(agenda, config, Strategy.PRIORIDADE, doctor_indices)
    fields = ("average_wait_minutes", "max_wait_minutes", "exceeded_wait_count",
              "exceeded_wait_percentage", "total_treated", "total_waiting")
    return {
        "results": {"FIFO": fifo, "PRIORIDADE": priority},
        "comparison": {
            "delta_definition": "PRIORIDADE - FIFO",
            "metrics_delta": {key: priority["metrics"][key] - fifo["metrics"][key] for key in fields},
            "average_wait_delta_by_risk": {
                risk: priority["metrics"]["by_risk"][risk]["average_wait_minutes"]
                - fifo["metrics"]["by_risk"][risk]["average_wait_minutes"]
                for risk in fifo["metrics"]["by_risk"]
            },
        },
    }
