"""CSV é uma entrada do motor; HTTP recebe o mesmo conjunto convertido em JSON."""
import csv
from dataclasses import asdict
from pathlib import Path

from app.core.models import MAX_EVENTS, EventType, InputEvent, SimulationError

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SCENARIOS = {
    "normal": "Chegadas espaçadas e dois médicos, sem formação prolongada de fila.",
    "sobrecarga": "Chegadas concentradas e dois médicos, com competição por recursos.",
    "crise": "20 chegadas simultâneas (2 vermelhos, 6 amarelos, 12 verdes); um médico indisponível por 40 minutos.",
}
ALIASES = {"evento": "type", "paciente_id": "patient_id", "risco": "risk",
           "duracao": "duration", "recurso": "resource_id"}


def load_csv(path: str | Path) -> list[InputEvent]:
    events = []
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        try:
            header = next(reader, None)
            if not header:
                raise SimulationError("CSV sem cabeçalho.")
            columns = [ALIASES.get(key.strip(), key.strip()) for key in header]
            allowed = {"timestamp", "type", "patient_id", "risk", "duration", "resource_id"}
            if not {"timestamp", "type"} <= set(columns) or not set(columns) <= allowed:
                raise SimulationError("Cabeçalho CSV inválido.")
            if len(columns) != len(set(columns)):
                raise SimulationError("Cabeçalho CSV contém colunas duplicadas.")

            for row in reader:
                if not row:
                    continue
                try:
                    if len(row) != len(columns):
                        raise SimulationError("Quantidade incorreta de colunas.")
                    data = {key: value.strip() or None for key, value in zip(columns, row)}
                    if data.get("type") == "CHEGADA":
                        data["type"] = EventType.CHEGADA_PACIENTE
                    if data.get("duration") is not None:
                        data["duration"] = int(data["duration"])
                    if len(events) == MAX_EVENTS:
                        raise SimulationError("Máximo de 10000 eventos por CSV.")
                    events.append(InputEvent(**data))
                except ValueError as exc:
                    raise SimulationError(f"CSV linha {reader.line_num}: {exc}") from exc
        except csv.Error as exc:
            raise SimulationError(f"CSV linha {reader.line_num}: formato CSV inválido ({exc}).") from exc
        except UnicodeDecodeError as exc:
            raise SimulationError("O CSV deve estar em UTF-8.") from exc
    return events


def get_scenario(name: str) -> dict:
    if name not in SCENARIOS:
        raise KeyError(name)
    return {"name": name, "description": SCENARIOS[name], "strategy": "PRIORIDADE",
            "config": {"number_of_doctors": 2, "alpha": 1.0},
            "events": [asdict(event) for event in load_csv(DATA_DIR / f"{name}.csv")]}


def list_scenarios() -> list[dict]:
    return [{"name": name, "description": description, "number_of_doctors": 2,
             "patient_count": sum(e.type == EventType.CHEGADA_PACIENTE
                                  for e in load_csv(DATA_DIR / f"{name}.csv"))}
            for name, description in SCENARIOS.items()]
