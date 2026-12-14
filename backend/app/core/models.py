from dataclasses import dataclass, field
from enum import StrEnum
from math import isfinite
import re


class Risk(StrEnum):
    VERMELHO = "VERMELHO"
    LARANJA = "LARANJA"
    AMARELO = "AMARELO"
    VERDE = "VERDE"
    AZUL = "AZUL"


class Strategy(StrEnum):
    FIFO = "FIFO"
    PRIORIDADE = "PRIORIDADE"


class EventType(StrEnum):
    CHEGADA_PACIENTE = "CHEGADA_PACIENTE"
    INICIO_ATENDIMENTO = "INICIO_ATENDIMENTO"
    FIM_ATENDIMENTO = "FIM_ATENDIMENTO"
    RECURSO_INDISPONIVEL = "RECURSO_INDISPONIVEL"
    RECURSO_DISPONIVEL = "RECURSO_DISPONIVEL"


class PatientStatus(StrEnum):
    AGUARDANDO = "AGUARDANDO"
    EM_ATENDIMENTO = "EM_ATENDIMENTO"
    ATENDIDO = "ATENDIDO"


class ResourceStatus(StrEnum):
    DISPONIVEL = "DISPONÍVEL"
    OCUPADO = "OCUPADO"
    INDISPONIVEL = "INDISPONÍVEL"


class SimulationError(ValueError):
    """Entrada semanticamente inválida, também utilizável fora da API."""


DEFAULT_BASE = dict(zip(Risk, (100.0, 80.0, 60.0, 40.0, 20.0)))
DEFAULT_LIMITS = dict(zip(Risk, (0.0, 10.0, 60.0, 120.0, 240.0)))
MAX_EVENTS = 10_000


def parse_time(value: str) -> int:
    """HH:MM, com horas >= 24 para simulações que atravessam dias."""
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{2,6}:[0-5][0-9]", value):
        raise SimulationError("timestamp deve usar HH:MM, como 08:01 ou 25:30.")
    hours, minutes = map(int, value.split(":"))
    return hours * 60 + minutes


def format_time(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def positive_int(value: int, label: str, minimum: int = 1) -> None:
    if type(value) is not int or value < minimum:
        raise SimulationError(f"{label} deve ser inteiro >= {minimum}.")


def _validate_unicode(value: str, label: str) -> None:
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise SimulationError(f"{label} deve conter texto Unicode válido.") from exc


@dataclass
class SimulationConfig:
    number_of_doctors: int = 2
    alpha: float = 1.0
    base_priorities: dict[Risk, float] = field(default_factory=lambda: DEFAULT_BASE.copy())
    wait_limits: dict[Risk, float] = field(default_factory=lambda: DEFAULT_LIMITS.copy())

    def __post_init__(self) -> None:
        positive_int(self.number_of_doctors, "number_of_doctors")
        if self.number_of_doctors > 100:
            raise SimulationError("number_of_doctors deve ser <= 100.")
        if isinstance(self.alpha, bool) or not isfinite(self.alpha) or self.alpha < 0:
            raise SimulationError("alpha deve ser finito e >= 0.")
        for name in ("base_priorities", "wait_limits"):
            values = getattr(self, name)
            if set(values) != set(Risk):
                raise SimulationError(f"{name} deve conter exatamente os cinco riscos.")
            if any(isinstance(v, bool) or not isfinite(v) or v < 0 for v in values.values()):
                raise SimulationError(f"{name} deve conter valores finitos >= 0.")
            setattr(self, name, {Risk(k): float(v) for k, v in values.items()})
        bases = [self.base_priorities[risk] for risk in Risk]
        if bases != sorted(bases, reverse=True):
            raise SimulationError("Prioridades-base devem decrescer de VERMELHO para AZUL.")


@dataclass(frozen=True)
class InputEvent:
    timestamp: str
    type: EventType
    patient_id: str | None = None
    risk: Risk | None = None
    duration: int | None = None
    resource_id: str | None = None

    def __post_init__(self) -> None:
        parse_time(self.timestamp)
        try:
            object.__setattr__(self, "type", EventType(self.type))
            if self.risk is not None:
                object.__setattr__(self, "risk", Risk(self.risk))
        except ValueError as exc:
            raise SimulationError("Tipo de evento ou risco inválido.") from exc
        if self.type == EventType.CHEGADA_PACIENTE:
            if not isinstance(self.patient_id, str) or not self.patient_id.strip():
                raise SimulationError("Chegada exige patient_id não vazio.")
            if self.patient_id != self.patient_id.strip() or len(self.patient_id) > 100:
                raise SimulationError("patient_id: até 100 caracteres, sem espaços nas extremidades.")
            _validate_unicode(self.patient_id, "patient_id")
            if self.risk is None or self.resource_id is not None:
                raise SimulationError("Chegada exige risk e não aceita resource_id.")
            positive_int(self.duration, "duration")
        elif self.type in (EventType.RECURSO_DISPONIVEL, EventType.RECURSO_INDISPONIVEL):
            if (not isinstance(self.resource_id, str) or not self.resource_id
                    or any(v is not None for v in (self.patient_id, self.risk, self.duration))):
                raise SimulationError("Evento de recurso exige apenas resource_id além de timestamp/type.")
            _validate_unicode(self.resource_id, "resource_id")
        else:
            raise SimulationError("Início e fim de atendimento são eventos internos automáticos.")


@dataclass
class Patient:
    id: str
    arrival_minute: int
    risk: Risk
    duration: int
    status: PatientStatus = PatientStatus.AGUARDANDO
    start_minute: int | None = None
    end_minute: int | None = None
    resource_id: str | None = None

    def wait(self, now: int) -> int:
        endpoint = self.start_minute if self.start_minute is not None else now
        return max(0, endpoint - self.arrival_minute)


@dataclass
class Doctor:
    id: str
    accepts_patients: bool = True
    patient_id: str | None = None

    @property
    def status(self) -> ResourceStatus:
        if self.patient_id is not None:
            return ResourceStatus.OCUPADO
        return ResourceStatus.DISPONIVEL if self.accepts_patients else ResourceStatus.INDISPONIVEL


class PatientRegistry:
    def __init__(self) -> None:
        self.by_id: dict[str, Patient] = {}

    def add(self, patient: Patient) -> None:
        if patient.id in self.by_id:
            raise SimulationError(f"Paciente duplicado: {patient.id}.")
        self.by_id[patient.id] = patient

    def get(self, patient_id: str) -> Patient:
        try:
            return self.by_id[patient_id]
        except KeyError as exc:
            raise SimulationError(f"Paciente inexistente: {patient_id}.") from exc
