from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from app.core.models import (
    DEFAULT_BASE, DEFAULT_LIMITS, MAX_EVENTS, EventType, InputEvent, PatientStatus, ResourceStatus,
    Risk, SimulationConfig, Strategy, parse_time,
)


class APIModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


NonNegativeNumber = Annotated[float, Field(ge=0, strict=True)]
InputEventType = Literal[
    EventType.CHEGADA_PACIENTE, EventType.RECURSO_INDISPONIVEL, EventType.RECURSO_DISPONIVEL,
]


class ConfigSchema(APIModel):
    number_of_doctors: Annotated[StrictInt, Field(ge=1, le=100)] = 2
    alpha: NonNegativeNumber = 1.0
    base_priorities: dict[Risk, NonNegativeNumber] = Field(default_factory=lambda: DEFAULT_BASE.copy())
    wait_limits: dict[Risk, NonNegativeNumber] = Field(default_factory=lambda: DEFAULT_LIMITS.copy())

    @model_validator(mode="after")
    def valid_domain_config(self):
        self.to_core()
        return self

    def to_core(self) -> SimulationConfig:
        return SimulationConfig(**self.model_dump())


class EventSchema(APIModel):
    timestamp: str
    type: InputEventType
    patient_id: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    risk: Risk | None = None
    duration: Annotated[StrictInt, Field(gt=0)] | None = None
    resource_id: str | None = None

    @field_validator("timestamp")
    @classmethod
    def valid_time(cls, value: str) -> str:
        parse_time(value)
        return value

    @model_validator(mode="after")
    def valid_event(self):
        self.to_core()
        return self

    def to_core(self) -> InputEvent:
        return InputEvent(self.timestamp, self.type, self.patient_id, self.risk, self.duration, self.resource_id)


class CompareRequest(APIModel):
    config: ConfigSchema = Field(default_factory=ConfigSchema)
    events: list[EventSchema] = Field(default_factory=list, max_length=MAX_EVENTS)


class SimulationRequest(CompareRequest):
    strategy: Strategy = Strategy.PRIORIDADE


class PatientResponse(APIModel):
    id: str
    arrival_timestamp: str
    arrival_minute: int
    risk: Risk
    status: PatientStatus
    wait_minutes: int
    duration_minutes: int
    start_timestamp: str | None
    start_minute: int | None
    end_timestamp: str | None
    end_minute: int | None
    resource_id: str | None


class ResourceResponse(APIModel):
    id: str
    status: ResourceStatus
    accepts_patients: bool
    patient_id: str | None


class HistoryItem(APIModel):
    sequence: int
    timestamp: str
    minute: int
    type: EventType
    patient_id: str | None
    resource_id: str | None
    queue_size: int


class TimelineItem(APIModel):
    timestamp: str
    minute: int
    queue_size: int
    received: int
    treated: int
    busy_resources: int
    available_resources: int
    unavailable_resources: int


class RiskMetrics(APIModel):
    received: int
    treated: int
    average_wait_minutes: float
    max_wait_minutes: int
    wait_limit_minutes: float
    exceeded_wait_count: int
    exceeded_wait_percentage: float


class WaitRankingItem(APIModel):
    patient_id: str
    wait_minutes: int


class Metrics(APIModel):
    total_received: int
    total_treated: int
    total_waiting: int
    total_in_service: int
    average_wait_minutes: float
    max_wait_minutes: int
    exceeded_wait_count: int
    exceeded_wait_percentage: float
    by_risk: dict[Risk, RiskMetrics]
    wait_ranking: list[WaitRankingItem]


class SimulationResponse(APIModel):
    strategy: Strategy
    config: ConfigSchema
    final_timestamp: str
    final_minute: int
    completed: bool
    patients: list[PatientResponse]
    resources: list[ResourceResponse]
    waiting_queue: list[str]
    event_history: list[HistoryItem]
    metrics: Metrics
    timeline: list[TimelineItem]


class MetricsDelta(APIModel):
    average_wait_minutes: float
    max_wait_minutes: int
    exceeded_wait_count: int
    exceeded_wait_percentage: float
    total_treated: int
    total_waiting: int


class Comparison(APIModel):
    delta_definition: Literal["PRIORIDADE - FIFO"]
    metrics_delta: MetricsDelta
    average_wait_delta_by_risk: dict[Risk, float]


class CompareResponse(APIModel):
    results: dict[Strategy, SimulationResponse]
    comparison: Comparison


class ScenarioSummary(APIModel):
    name: str
    description: str
    number_of_doctors: int
    patient_count: int


class ScenarioResponse(SimulationRequest):
    name: str
    description: str


class ConfigResponse(APIModel):
    api_version: str
    defaults: ConfigSchema
    risks: list[Risk]
    strategies: list[Strategy]
    input_event_types: list[EventType]
    resource_ids: list[str]
    time_unit: Literal["minutes"]
    timestamp_format: str
    academic_notice: str


class HealthResponse(APIModel):
    status: Literal["ok"]
    version: str


class ErrorIssue(APIModel):
    location: list[str | int]
    message: str
    type: str


class ErrorDetail(APIModel):
    code: str
    message: str
    issues: list[ErrorIssue]


class ErrorResponse(APIModel):
    error: ErrorDetail
