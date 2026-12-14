"""Contrato e funções das rotas, executáveis mesmo sem sockets locais.

Estes testes complementam, mas não substituem, os de integração HTTP.
"""
import json
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from app.api.routes import compare_simulations, config, run_simulation, scenario, scenarios
from app.core.models import SimulationError
from app.main import app
from app.schemas.api import (
    CompareRequest, CompareResponse, ConfigResponse, ConfigSchema, ErrorResponse,
    HealthResponse, ScenarioResponse, ScenarioSummary, SimulationRequest, SimulationResponse,
)

ROOT = Path(__file__).resolve().parents[1]


def request_data():
    return {"strategy": "PRIORIDADE", "config": {"number_of_doctors": 1},
            "events": [{"timestamp": "08:00", "type": "CHEGADA_PACIENTE",
                        "patient_id": "P1", "risk": "VERDE", "duration": 10}]}


def test_config_health_and_catalog_models():
    assert len(ConfigResponse.model_validate(config()).risks) == 5
    assert len([ScenarioSummary.model_validate(row) for row in scenarios()]) == 3
    health = next(route.endpoint for route in app.routes if getattr(route, "path", "") == "/health")
    assert HealthResponse.model_validate(health()).status == "ok"


@pytest.mark.parametrize("name", ["normal", "sobrecarga", "crise"])
def test_route_functions_with_real_scenarios_and_typed_responses(name):
    data = ScenarioResponse.model_validate(scenario(name)).model_dump(exclude={"name", "description"})
    result = SimulationResponse.model_validate(run_simulation(SimulationRequest.model_validate(data)))
    assert result.completed
    data.pop("strategy")
    comparison = CompareResponse.model_validate(compare_simulations(CompareRequest.model_validate(data)))
    assert result.model_dump() == comparison.results["PRIORIDADE"].model_dump()
    assert comparison.results["FIFO"].metrics.total_received == result.metrics.total_received


@pytest.mark.parametrize("field,value", [
    ("duration", 0), ("duration", -1), ("duration", 1.5), ("duration", True),
    ("patient_id", ""), ("patient_id", " P1 "), ("risk", "ROXO"),
    ("timestamp", "8:00"), ("timestamp", "08:99"), ("type", "FIM_ATENDIMENTO"),
    ("resource_id", "MEDICO_01"),
])
def test_request_validation(field, value):
    data = request_data()
    data["events"][0][field] = value
    with pytest.raises(ValidationError):
        SimulationRequest.model_validate(data)


@pytest.mark.parametrize("data", [
    {"number_of_doctors": 0}, {"number_of_doctors": 101}, {"number_of_doctors": True},
    {"alpha": -1}, {"alpha": True}, {"alpha": float("inf")}, {"alpha": float("nan")},
    {"alpha": "1"}, {"wait_limits": {}}, {"base_priorities": {}}, {"typo": 1},
])
def test_configuration_validation(data):
    with pytest.raises(ValidationError):
        ConfigSchema.model_validate(data)


def test_unknown_fields_rejected_and_comparison_excludes_strategy():
    with pytest.raises(ValidationError):
        SimulationRequest.model_validate({"typo": 1})
    with pytest.raises(ValidationError):
        CompareRequest.model_validate(request_data())


def test_missing_scenario_and_domain_errors():
    with pytest.raises(HTTPException) as exc:
        scenario("../README.md")
    assert exc.value.status_code == 404
    data = request_data()
    data["events"] *= 2
    with pytest.raises(SimulationError, match="duplicado"):
        run_simulation(SimulationRequest.model_validate(data))
    data["events"] = [{"timestamp": "08:00", "type": "RECURSO_INDISPONIVEL", "resource_id": "MEDICO_99"}]
    with pytest.raises(SimulationError, match="inexistente"):
        run_simulation(SimulationRequest.model_validate(data))


def resolve_immediate(coroutine):
    # Os handlers de erro só constroem JSONResponse, sem I/O ou suspensão.
    try:
        coroutine.send(None)
    except StopIteration as stop:
        return stop.value
    finally:
        coroutine.close()
    raise AssertionError("Handler passou a exigir I/O; usar os testes HTTP.")


@pytest.mark.parametrize("error,status,code", [
    (SimulationError("Paciente duplicado: P1."), 422, "SIMULATION_ERROR"),
    (HTTPException(404, "Cenário não encontrado."), 404, "NOT_FOUND"),
    (HTTPException(405, "Método não permitido."), 405, "HTTP_ERROR"),
    (RequestValidationError([{"loc": ("body", "duration"), "msg": "Inválido", "type": "value_error"}]), 422, "VALIDATION_ERROR"),
])
def test_error_handler_contract_without_http(error, status, code):
    kind = next(cls for cls in type(error).__mro__ if cls in app.exception_handlers)
    response = resolve_immediate(app.exception_handlers[kind](None, error))
    result = ErrorResponse.model_validate_json(response.body)
    assert response.status_code == status
    assert result.error.code == code


@pytest.mark.parametrize("name", ["minimal", "normal", "sobrecarga", "crise"])
def test_saved_requests_responses_match_execution(name):
    data = json.loads((ROOT / "docs" / "examples" / f"{name}_request.json").read_text(encoding="utf-8"))
    saved = (ROOT / "docs" / "examples" / f"{name}_response.json").read_text(encoding="utf-8")
    result = run_simulation(SimulationRequest.model_validate(data))
    assert SimulationResponse.model_validate(result) == SimulationResponse.model_validate_json(saved)


def test_exported_openapi_matches_app():
    exported = json.loads((ROOT / "docs" / "openapi.json").read_text(encoding="utf-8"))
    assert exported == app.openapi()


def test_pending_patient_nullability():
    data = request_data()
    data["events"].append({"timestamp": "08:00", "type": "RECURSO_INDISPONIVEL", "resource_id": "MEDICO_01"})
    result = SimulationResponse.model_validate(run_simulation(SimulationRequest.model_validate(data)))
    assert result.completed is False
    assert result.patients[0].start_minute is None
    assert result.patients[0].end_timestamp is None
    assert result.patients[0].resource_id is None
    assert result.waiting_queue == ["P1"]
