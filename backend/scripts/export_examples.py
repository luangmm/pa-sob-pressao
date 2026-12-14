"""Reproduz exemplos e evidências com o contrato público atual."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.core.models import InputEvent, SimulationConfig
from app.core.simulation import compare, simulate
from app.main import app
from app.scenarios import SCENARIOS, get_scenario


def write(path: Path, content: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    evidence = []
    for name in SCENARIOS:
        scenario = get_scenario(name)
        request = {key: scenario[key] for key in ("strategy", "config", "events")}
        inputs = [InputEvent(**event) for event in request["events"]]
        config = SimulationConfig(**request["config"])
        write(ROOT / "docs" / "examples" / f"{name}_request.json", request)
        result = compare(inputs, config)
        write(ROOT / "docs" / "examples" / f"{name}_compare.json", result)
        write(ROOT / "docs" / "examples" / f"{name}_response.json", result["results"]["PRIORIDADE"])
        for strategy, run in result["results"].items():
            evidence.append({"scenario": name, "strategy": strategy,
                             "metrics": run["metrics"], "final_timestamp": run["final_timestamp"]})
    write(ROOT / "docs" / "scenario-results.json", {"runs": evidence})
    write(ROOT / "docs" / "openapi.json", app.openapi())
    # Exemplo curto do contrato, também verificado pelos testes.
    short = {"strategy": "PRIORIDADE", "config": {"number_of_doctors": 1, "alpha": 1.0},
             "events": [{"timestamp": "08:00", "type": "CHEGADA_PACIENTE",
                         "patient_id": "P001", "risk": "VERDE", "duration": 10}]}
    write(ROOT / "docs" / "examples" / "minimal_request.json", short)
    write(ROOT / "docs" / "examples" / "minimal_response.json",
          simulate([InputEvent(**event) for event in short["events"]], SimulationConfig(1)))
    print("Exemplos, OpenAPI e resultados dos três cenários atualizados.")


if __name__ == "__main__":
    main()
