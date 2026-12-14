from fastapi import APIRouter, HTTPException

from app.config import ACADEMIC_NOTICE, VERSION
from app.core.models import EventType, Risk, Strategy
from app.core.simulation import compare, simulate
from app.scenarios import get_scenario, list_scenarios
from app.schemas.api import (
    CompareRequest, CompareResponse, ConfigResponse, ConfigSchema, ErrorResponse,
    ScenarioResponse, ScenarioSummary, SimulationRequest, SimulationResponse,
)

router = APIRouter(prefix="/api/v1", responses={422: {"model": ErrorResponse, "description": "Entrada inválida."}})


@router.get("/config", response_model=ConfigResponse)
def config():
    defaults = ConfigSchema()
    return {"api_version": VERSION, "defaults": defaults, "risks": list(Risk),
            "strategies": list(Strategy), "input_event_types": [EventType.CHEGADA_PACIENTE,
            EventType.RECURSO_INDISPONIVEL, EventType.RECURSO_DISPONIVEL],
            "resource_ids": [f"MEDICO_{i:02d}" for i in range(1, defaults.number_of_doctors + 1)],
            "time_unit": "minutes", "timestamp_format": "HH:MM (horas podem exceder 23)",
            "academic_notice": ACADEMIC_NOTICE}


@router.get("/scenarios", response_model=list[ScenarioSummary])
def scenarios():
    return list_scenarios()


@router.get("/scenarios/{nome}", response_model=ScenarioResponse,
            responses={404: {"model": ErrorResponse}})
def scenario(nome: str):
    try:
        return get_scenario(nome)
    except KeyError:
        raise HTTPException(404, "Cenário não encontrado.") from None


@router.post("/simulations/compare", response_model=CompareResponse)
def compare_simulations(request: CompareRequest):
    return compare([event.to_core() for event in request.events], request.config.to_core())


@router.post("/simulations", response_model=SimulationResponse)
def run_simulation(request: SimulationRequest):
    return simulate([event.to_core() for event in request.events], request.config.to_core(), request.strategy)
