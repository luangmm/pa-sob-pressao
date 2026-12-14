import pytest
import socket
from fastapi.testclient import TestClient

from app.main import app, create_app

client = TestClient(app)


@pytest.fixture(scope="module", autouse=True)
def require_local_sockets():
    # O loop asyncio do Windows usa socketpair mesmo no TestClient em memória.
    # Evita travar a suíte quando o sistema proíbe também sockets de loopback.
    try:
        with socket.socket() as listener, socket.socket() as connector:
            listener.settimeout(0.5)
            connector.settimeout(0.5)
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            connector.connect(listener.getsockname())
            connection, _ = listener.accept()
            connection.close()
    except OSError as exc:
        pytest.skip(f"Sockets locais bloqueados pelo ambiente: {exc}")


def payload():
    return {"strategy": "PRIORIDADE", "config": {"number_of_doctors": 1, "alpha": 1},
            "events": [{"timestamp": "08:00", "type": "CHEGADA_PACIENTE", "patient_id": "P1", "risk": "VERDE", "duration": 10}]}


def test_health_config_and_openapi():
    assert client.get("/health").json() == {"status": "ok", "version": "1.0.0"}
    config = client.get("/api/v1/config").json()
    assert len(config["risks"]) == 5
    assert config["defaults"]["wait_limits"]["VERMELHO"] == 0
    schema = client.get("/openapi.json").json()
    assert "/api/v1/simulations/compare" in schema["paths"]
    assert "SimulationResponse" in schema["components"]["schemas"]
    event_schemas = schema["components"]["schemas"]
    assert set(event_schemas["EventSchema"]["properties"]["type"]["enum"]) == set(config["input_event_types"])
    assert {"INICIO_ATENDIMENTO", "FIM_ATENDIMENTO"} <= set(event_schemas["EventType"]["enum"])
    assert client.get("/docs").status_code == 200


@pytest.mark.parametrize("name", ["normal", "sobrecarga", "crise"])
def test_scenario_fetch_run_and_compare(name):
    assert len(client.get("/api/v1/scenarios").json()) == 3
    scenario = client.get(f"/api/v1/scenarios/{name}")
    assert scenario.status_code == 200
    request = scenario.json()
    request.pop("name")
    request.pop("description")
    result = client.post("/api/v1/simulations", json=request)
    assert result.status_code == 200, result.text
    assert result.json()["completed"]
    request.pop("strategy")
    response = client.post("/api/v1/simulations/compare", json=request)
    assert response.status_code == 200, response.text
    assert set(response.json()["results"]) == {"FIFO", "PRIORIDADE"}


def test_patient_response_types_and_nullable_fields():
    response = client.post("/api/v1/simulations", json=payload())
    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"strategy", "config", "final_timestamp", "final_minute", "completed", "patients", "resources", "waiting_queue", "event_history", "metrics", "timeline"}
    patient = data["patients"][0]
    assert patient["start_timestamp"] == "08:00"
    assert patient["end_timestamp"] == "08:10"
    assert patient["status"] == "ATENDIDO"
    assert data["resources"][0]["patient_id"] is None
    assert data["metrics"]["average_wait_minutes"] == 0.0


@pytest.mark.parametrize("field,value", [("duration", 0), ("duration", -2), ("duration", 1.5), ("duration", True),
                                         ("risk", "ROXO"), ("timestamp", "8:00"), ("timestamp", "08:99"),
                                         ("patient_id", ""), ("patient_id", " P1 "),
                                         ("type", "FIM_ATENDIMENTO")])
def test_invalid_event_returns_structured_422(field, value):
    request = payload()
    request["events"][0][field] = value
    response = client.post("/api/v1/simulations", json=request)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert response.json()["error"]["issues"]


@pytest.mark.parametrize("config", [{"number_of_doctors": 0}, {"number_of_doctors": 101},
                                    {"number_of_doctors": True}, {"alpha": -1},
                                    {"wait_limits": {}}, {"base_priorities": {}}, {"unknown": 1}])
def test_invalid_config_returns_422(config):
    request = payload()
    request["config"] = config
    assert client.post("/api/v1/simulations", json=request).status_code == 422


def test_domain_errors():
    request = payload()
    request["events"] *= 2
    response = client.post("/api/v1/simulations", json=request)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "SIMULATION_ERROR"
    request["events"] = [{"timestamp": "08:00", "type": "RECURSO_INDISPONIVEL", "resource_id": "MEDICO_99"}]
    assert client.post("/api/v1/simulations", json=request).status_code == 422


def test_unpaired_unicode_surrogate_in_resource_id_returns_422():
    request = b'{"events":[{"timestamp":"08:00","type":"RECURSO_DISPONIVEL","resource_id":"\\ud800"}]}'
    response = client.post("/api/v1/simulations", content=request, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


@pytest.mark.parametrize("strategy", ["FIFO", "PRIORIDADE"])
def test_very_large_duration_returns_422_if_average_is_out_of_range(strategy):
    request = payload()
    request["strategy"] = strategy
    request["events"][0]["duration"] = 10**309
    response = client.post("/api/v1/simulations", json=request)
    assert response.status_code == 200
    assert response.json()["final_minute"] == 10**309 + 480

    request["events"].append({**request["events"][0], "patient_id": "P2", "duration": 1})
    response = client.post("/api/v1/simulations", json=request)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "SIMULATION_ERROR"


def test_compression_preserves_json_and_respects_encoding_preference():
    path = "/api/v1/simulations"
    request = payload()
    identity = client.post(path, json=request, headers={"Accept-Encoding": "identity"})
    assert identity.status_code == 200
    assert "content-encoding" not in identity.headers
    assert "accept-encoding" in identity.headers["vary"].lower()

    compressed = client.post(path, json=request, headers={"Accept-Encoding": "GZip;q=0.8"})
    assert compressed.json() == identity.json()
    assert compressed.headers["content-encoding"] == "gzip"
    assert int(compressed.headers["content-length"]) < len(identity.content)

    for header in ("br, gzip;q=0", "x-gzip-placeholder", "gzip;q=0, *;q=1", "identity;q=1, gzip;q=0.5"):
        uncompressed = client.post(path, json=request, headers={"Accept-Encoding": header})
        assert uncompressed.content == identity.content
        assert "content-encoding" not in uncompressed.headers

    wildcard = client.post(path, json=request, headers={"Accept-Encoding": "*;q=1, identity;q=0"})
    assert wildcard.headers["content-encoding"] == "gzip"
    assert "content-encoding" not in client.get("/health", headers={"Accept-Encoding": "gzip"}).headers


def test_scenario_path_is_not_arbitrary_file_access():
    response = client.get("/api/v1/scenarios/missing")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert client.get("/api/v1/scenarios/README.md").status_code == 404


def test_request_isolation():
    data = payload()
    first = client.post("/api/v1/simulations", json=data).json()
    assert client.post("/api/v1/simulations", json=data).json() == first
    assert client.post("/api/v1/simulations", json={}).json()["patients"] == []


def test_extra_fields_and_compare_strategy_rejected():
    request = payload()
    request["typo"] = 1
    assert client.post("/api/v1/simulations", json=request).status_code == 422
    assert client.post("/api/v1/simulations/compare", json=payload()).status_code == 422


def test_cors_preflight_and_configurable_origins(monkeypatch):
    headers = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
               "Access-Control-Request-Headers": "content-type"}
    response = client.options("/api/v1/simulations", headers=headers)
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:9999")
    with TestClient(create_app()) as custom:
        assert custom.options("/api/v1/simulations", headers=headers).status_code == 400
        headers["Origin"] = "http://localhost:9999"
        assert custom.options("/api/v1/simulations", headers=headers).status_code == 200


def test_malformed_json_is_structured_error():
    response = client.post("/api/v1/simulations", content='{bad', headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_security_headers_and_trusted_hosts():
    response = client.get("/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "camera=()" in response.headers["permissions-policy"]

    rejected = client.get("/health", headers={"Host": "attacker.example"})
    assert rejected.status_code == 400
    assert rejected.headers["x-content-type-options"] == "nosniff"


def test_large_request_body_is_rejected_before_json_parsing():
    response = client.post(
        "/api/v1/simulations",
        content=b"x" * (5 * 1024 * 1024 + 1),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"


@pytest.mark.parametrize("origin", ["*", "file:///tmp/app", "http://user:pass@localhost:5173", "http://localhost:5173/path"])
def test_invalid_cors_origin_configuration_fails_closed(monkeypatch, origin):
    monkeypatch.setenv("CORS_ORIGINS", origin)
    with pytest.raises(ValueError, match="CORS"):
        create_app()
