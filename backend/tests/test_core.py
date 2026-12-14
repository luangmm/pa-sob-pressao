from collections import Counter
from dataclasses import asdict
from itertools import repeat
import json
import os
import random
import sys
import subprocess

import pytest

from app.core.models import (
    MAX_EVENTS, InputEvent, Patient, PatientRegistry, Risk, SimulationConfig,
    SimulationError, Strategy, format_time, parse_time,
)
from app.core.priority import priority_score
from app.core.queue_manager import QueueManager
from app.core.simulation import compare, simulate
from app.scenarios import DATA_DIR, SCENARIOS, load_csv


def arrival(pid, time="08:00", risk="VERDE", duration=10):
    return InputEvent(time, "CHEGADA_PACIENTE", pid, risk, duration)


def resource(time, available, rid="MEDICO_01"):
    return InputEvent(time, "RECURSO_DISPONIVEL" if available else "RECURSO_INDISPONIVEL", resource_id=rid)


def starts(result):
    return [e["patient_id"] for e in result["event_history"] if e["type"] == "INICIO_ATENDIMENTO"]


def test_registry_lookup_and_duplicate():
    registry = PatientRegistry()
    patient = Patient("P", 480, Risk.VERDE, 10)
    registry.add(patient)
    assert registry.get("P") is patient
    with pytest.raises(SimulationError, match="duplicado"):
        registry.add(patient)
    with pytest.raises(SimulationError, match="inexistente"):
        registry.get("missing")


def test_fifo_queue_and_empty():
    queue = QueueManager(Strategy.FIFO, SimulationConfig())
    assert queue.pop(480) is None
    for pid in ("A", "B", "C"):
        queue.add(Patient(pid, 480, Risk.VERDE, 10))
    assert queue.ordered_ids(480) == ["A", "B", "C"]
    assert [queue.pop(480).id for _ in range(3)] == ["A", "B", "C"]
    assert queue.pop(480) is None


def test_queue_rejects_duplicate_and_out_of_order():
    queue = QueueManager(Strategy.FIFO, SimulationConfig())
    queue.add(Patient("B", 480, Risk.VERDE, 10))
    with pytest.raises(SimulationError):
        queue.add(Patient("B", 480, Risk.VERDE, 10))
    with pytest.raises(SimulationError, match="ordenadas"):
        queue.add(Patient("A", 470, Risk.VERDE, 10))


def test_priority_risk_and_ties():
    queue = QueueManager(Strategy.PRIORIDADE, SimulationConfig(alpha=0))
    queue.add(Patient("B", 480, Risk.VERDE, 10))
    queue.add(Patient("C", 480, Risk.VERMELHO, 10))
    queue.add(Patient("A", 480, Risk.VERMELHO, 10))
    assert [queue.pop(480).id for _ in range(3)] == ["A", "C", "B"]


def test_aging_recalculated_when_clock_advances():
    config = SimulationConfig(alpha=1)
    queue = QueueManager(Strategy.PRIORIDADE, config)
    old = Patient("old", 0, Risk.AZUL, 5)
    queue.add(old)
    assert priority_score(old, 0, config) == 20
    assert priority_score(old, 100, config) == 120
    queue.add(Patient("new", 90, Risk.VERMELHO, 5))
    assert queue.pop(100).id == "old"


def test_alpha_changes_selection_against_new_arrivals():
    events = [resource("00:00", False), arrival("old", "00:00", "AZUL"),
              arrival("new", "01:30", "VERMELHO"), resource("01:40", True)]
    assert starts(simulate(events, SimulationConfig(1, alpha=0))) == ["new", "old"]
    assert starts(simulate(events, SimulationConfig(1, alpha=1))) == ["old", "new"]


@pytest.mark.parametrize("alpha,now", [(1.0, 10**18), (1e308, 3)])
def test_score_ties_at_the_current_clock_preserve_arrival_and_id(alpha, now):
    queue = QueueManager(Strategy.PRIORIDADE, SimulationConfig(alpha=alpha))
    queue.add(Patient("C", 1, Risk.VERDE, 1))
    queue.add(Patient("B", 0, Risk.AZUL, 1))
    queue.add(Patient("A", 0, Risk.AZUL, 1))

    # O score pode empatar por arredondamento ou por transbordar para +inf.
    # A chave algébrica base - alpha * chegada escolheria C no primeiro caso.
    assert queue.ordered_ids(now) == ["A", "B", "C"]
    assert [queue.pop(now).id for _ in range(3)] == ["A", "B", "C"]
    assert queue.pop(now) is None


def test_priority_dispatch_at_the_ten_thousand_event_limit():
    risks = list(Risk)
    config = SimulationConfig(1)
    events = [arrival(f"P{i:05d}", "00:00", risks[i % len(risks)], duration=1)
              for i in reversed(range(10_000))]
    expected = [f"P{i:05d}" for index in range(len(risks))
                for i in range(index, len(events), len(risks))]

    result = simulate(events, config)

    assert starts(result) == expected
    assert result["completed"] and result["waiting_queue"] == []
    assert result["final_minute"] == 10_000
    assert len(result["event_history"]) == 30_000
    assert result["event_history"][9_999]["queue_size"] == 10_000
    metrics = result["metrics"]
    assert metrics["total_received"] == metrics["total_treated"] == 10_000
    assert metrics["average_wait_minutes"] == 4_999.5
    assert metrics["max_wait_minutes"] == 9_999
    assert metrics["exceeded_wait_count"] == 9_999
    assert [row["patient_id"] for row in metrics["wait_ranking"]] == expected[::-1]
    assert all(metrics["by_risk"][risk]["treated"] == 2_000 for risk in risks)


@pytest.mark.parametrize("run", [simulate, compare])
def test_event_limit_stops_consuming_iterable(run):
    def too_many_events():
        yield from repeat(arrival("A"), MAX_EVENTS + 1)
        pytest.fail("A leitura deve parar assim que exceder o limite de eventos.")

    with pytest.raises(SimulationError, match="10000 eventos"):
        run(too_many_events())


def test_priority_calculates_a_representable_product_for_a_very_large_wait():
    patient = Patient("A", 0, Risk.VERDE, 1)
    assert priority_score(patient, 10**320, SimulationConfig(alpha=0.0)) == 40.0
    assert priority_score(patient, 10**320, SimulationConfig(alpha=1e-300)) == pytest.approx(1e20)


def test_simultaneous_arrivals_batch_before_dispatch():
    events = [arrival("green", risk="VERDE"), arrival("red", risk="VERMELHO")]
    result = simulate(events, SimulationConfig(1))
    assert starts(result) == ["red", "green"]
    assert result == simulate(list(reversed(events)), SimulationConfig(1))


def test_one_hundred_doctors_keep_numeric_dispatch_and_consistent_timeline():
    events = [arrival(f"P{i:03}", "00:00", duration=2) for i in reversed(range(1, 102))]
    events.extend([resource("00:01", False, "MEDICO_100")] * 2)
    events.extend([resource("00:01", True, "MEDICO_99")] * 2)
    events.extend([resource("00:04", False, "MEDICO_100"), resource("00:04", True, "MEDICO_100")])
    result = simulate(events, SimulationConfig(100))

    history = result["event_history"]
    assert [e["resource_id"] for e in history if e["type"] == "INICIO_ATENDIMENTO"] == [
        *[f"MEDICO_{i:02}" for i in range(1, 101)], "MEDICO_01",
    ]
    assert [e["resource_id"] for e in history if e["type"] == "FIM_ATENDIMENTO" and e["minute"] == 2] == sorted(
        f"MEDICO_{i:02}" for i in range(1, 101)
    )
    assert [(row["minute"], row["busy_resources"], row["available_resources"], row["unavailable_resources"])
            for row in result["timeline"]] == [(0, 100, 0, 0), (1, 100, 0, 0), (2, 1, 98, 1), (4, 0, 100, 0)]


def test_finish_resource_changes_arrival_and_dispatch_order():
    events = [arrival("A"), arrival("B", "08:10", "VERMELHO"),
              resource("08:10", False), resource("08:20", True)]
    result = simulate(events, SimulationConfig(1))
    batch = [e["type"] for e in result["event_history"] if e["timestamp"] == "08:10"]
    assert batch == ["FIM_ATENDIMENTO", "RECURSO_INDISPONIVEL", "CHEGADA_PACIENTE"]
    assert result["patients"][1]["start_timestamp"] == "08:20"


def test_availability_wins_when_both_resource_events_share_timestamp():
    events = [arrival("A"), resource("08:00", True), resource("08:00", False)]
    assert simulate(events, SimulationConfig(1))["patients"][0]["start_timestamp"] == "08:00"


def test_unavailability_while_busy_does_not_interrupt_and_blocks_next():
    events = [arrival("A", duration=20), arrival("B", "08:01"),
              resource("08:05", False), resource("08:30", True)]
    result = simulate(events, SimulationConfig(1))
    assert result["patients"][0]["end_timestamp"] == "08:20"
    assert result["patients"][1]["start_timestamp"] == "08:30"
    assert result["patients"][1]["wait_minutes"] == 29


def test_permanent_unavailability_returns_final_queue_and_partial_metrics():
    result = simulate([resource("08:00", False), arrival("A"), arrival("B", "08:10")], SimulationConfig(1))
    assert result["completed"] is False
    assert result["waiting_queue"] == ["A", "B"]
    assert result["metrics"]["total_treated"] == 0
    assert result["metrics"]["average_wait_minutes"] == 5
    assert result["resources"][0]["status"] == "INDISPONÍVEL"


def test_aging_and_wait_metrics_across_simultaneous_doctor_outages():
    doctor_1, doctor_2 = "MEDICO_01", "MEDICO_02"
    config = SimulationConfig(2)
    config.wait_limits[Risk.VERMELHO] = 5
    config.wait_limits[Risk.AZUL] = 100
    events = [
        arrival("R2", "00:00", Risk.VERMELHO, 20), arrival("OLD", "00:00", Risk.AZUL, 4),
        arrival("R1", "00:00", Risk.VERMELHO, 5), resource("00:04", False, doctor_2),
        resource("00:05", False, doctor_1), arrival("R4", "01:59", Risk.VERMELHO, 2),
        arrival("R3", "01:59", Risk.VERMELHO, 2), resource("02:00", True, doctor_2),
        resource("02:00", True, doctor_1), resource("02:01", False, doctor_1),
        resource("02:02", False, doctor_2),
    ]

    result = simulate(reversed(events), config)
    patients = {patient["id"]: patient for patient in result["patients"]}
    timeline = {row["minute"]: row for row in result["timeline"]}

    assert starts(result) == ["R1", "R2", "OLD", "R3"]
    assert (patients["OLD"]["resource_id"], patients["OLD"]["end_minute"]) == (doctor_1, 124)
    assert (patients["R3"]["resource_id"], patients["R3"]["end_minute"]) == (doctor_2, 122)
    assert patients["R2"]["end_minute"] == 20
    assert timeline[120]["busy_resources"] == 2
    assert timeline[122]["unavailable_resources"] == 1
    assert timeline[124]["unavailable_resources"] == 2
    assert result["waiting_queue"] == ["R4"] and not result["completed"]
    assert patients["R4"]["start_minute"] is None and patients["R4"]["wait_minutes"] == 5
    metrics = result["metrics"]
    assert (metrics["total_treated"], metrics["total_waiting"], metrics["total_in_service"]) == (4, 1, 0)
    assert metrics["average_wait_minutes"] == 25.2
    assert metrics["exceeded_wait_count"] == 1 and metrics["exceeded_wait_percentage"] == 20.0
    assert metrics["by_risk"][Risk.VERMELHO]["exceeded_wait_count"] == 0
    assert metrics["by_risk"][Risk.AZUL]["exceeded_wait_percentage"] == 100.0
    assert [(row["patient_id"], row["wait_minutes"]) for row in metrics["wait_ranking"]] == [
        ("OLD", 120), ("R4", 5), ("R3", 1), ("R1", 0), ("R2", 0),
    ]


def test_metrics_known_example_and_strict_wait_limit():
    config = SimulationConfig(1, alpha=0)
    config.wait_limits[Risk.VERDE] = 5
    result = simulate([arrival("A"), arrival("B", "08:05"), arrival("C", "08:06")], config)
    metrics = result["metrics"]
    assert [p["wait_minutes"] for p in result["patients"]] == [0, 5, 14]
    assert metrics["average_wait_minutes"] == pytest.approx(19 / 3)
    assert metrics["max_wait_minutes"] == 14
    assert metrics["total_received"] == metrics["total_treated"] == 3
    assert metrics["exceeded_wait_count"] == 1
    assert metrics["exceeded_wait_percentage"] == pytest.approx(100 / 3)
    assert metrics["by_risk"]["VERDE"]["average_wait_minutes"] == pytest.approx(19 / 3)
    assert metrics["by_risk"]["AZUL"]["average_wait_minutes"] == 0
    assert [p["patient_id"] for p in metrics["wait_ranking"]] == ["C", "B", "A"]


@pytest.mark.parametrize("strategy", list(Strategy))
def test_empty_simulation(strategy):
    result = simulate([], strategy=strategy)
    assert result["completed"]
    assert result["final_timestamp"] == "00:00"
    assert result["metrics"]["total_received"] == 0
    assert result["metrics"]["average_wait_minutes"] == 0
    assert not result["event_history"] and not result["timeline"]


def test_compare_deterministic_and_does_not_mutate_inputs():
    events = [arrival("A"), arrival("B", "08:01"), arrival("C", "08:02", "VERMELHO")]
    config = SimulationConfig(1)
    before = [asdict(e) for e in events], asdict(config)
    result = compare(events, config)
    assert result == compare(events, config)
    assert result["results"]["FIFO"] == simulate(events, config, Strategy.FIFO)
    assert result["results"]["PRIORIDADE"] == simulate(events, config, Strategy.PRIORIDADE)
    assert before == ([asdict(e) for e in events], asdict(config))
    assert starts(result["results"]["FIFO"]) == ["A", "B", "C"]
    assert starts(result["results"]["PRIORIDADE"]) == ["A", "C", "B"]
    assert result["comparison"]["average_wait_delta_by_risk"]["VERMELHO"] == -10
    result["results"]["FIFO"]["patients"][0]["id"] = "changed"
    assert result["results"]["PRIORIDADE"]["patients"][0]["id"] == "A"


def test_duplicate_id_and_nonexistent_doctor_rejected():
    with pytest.raises(SimulationError, match="duplicado"):
        simulate([arrival("A"), arrival("A", "08:01")])
    with pytest.raises(SimulationError, match="inexistente"):
        simulate([resource("08:00", False, "MEDICO_99")])


@pytest.mark.parametrize("value", ["8:00", "08:60", "-1:00", "08:00:00", "hoje", "08:0"])
def test_invalid_timestamps(value):
    with pytest.raises(SimulationError):
        parse_time(value)


def test_cross_day_times_and_midnight_start():
    result = simulate([arrival("A", "23:55", duration=10), arrival("B", "24:00")], SimulationConfig(1))
    assert result["patients"][0]["end_timestamp"] == "24:05"
    assert result["patients"][1]["wait_minutes"] == 5
    assert simulate([arrival("A", "00:00")])["patients"][0]["start_timestamp"] == "00:00"


@pytest.mark.parametrize("duration", [0, -1, True, 1.5])
def test_invalid_durations(duration):
    with pytest.raises(SimulationError):
        arrival("A", duration=duration)


@pytest.mark.parametrize("kwargs", [
    {"number_of_doctors": 0}, {"number_of_doctors": True}, {"number_of_doctors": 101},
    {"alpha": -1}, {"alpha": float("nan")}, {"alpha": float("inf")},
    {"wait_limits": {}}, {"base_priorities": {}},
])
def test_invalid_config(kwargs):
    with pytest.raises(SimulationError):
        SimulationConfig(**kwargs)


@pytest.mark.parametrize("name,count", [("normal", 6), ("sobrecarga", 12), ("crise", 20)])
def test_all_scenarios(name, count):
    for result in compare(load_csv(DATA_DIR / f"{name}.csv"))["results"].values():
        assert result["completed"]
        assert result["metrics"]["total_received"] == result["metrics"]["total_treated"] == count
        assert not result["waiting_queue"]
        assert all(r["status"] == "DISPONÍVEL" for r in result["resources"])
        assert len(result["event_history"]) == 3 * count + (2 if name == "crise" else 0)


def test_crisis_composition_and_outage():
    events = load_csv(DATA_DIR / "crise.csv")
    counts = Counter(e.risk for e in events if e.patient_id)
    assert counts == {Risk.VERMELHO: 2, Risk.AMARELO: 6, Risk.VERDE: 12}
    result = simulate(events)
    assert starts(result)[0] == "C019"
    starts_doctor2 = [e for e in result["event_history"] if e["type"] == "INICIO_ATENDIMENTO" and e["resource_id"] == "MEDICO_02"]
    assert min(e["minute"] for e in starts_doctor2) >= 520


def test_scenarios_have_distinct_waiting_patterns():
    values = [simulate(load_csv(DATA_DIR / f"{name}.csv"))["metrics"]["average_wait_minutes"] for name in SCENARIOS]
    assert values[0] == 0 and values[1] > 0 and values[2] > 0
    assert len(set(values)) == 3


def test_csv_portuguese_headers_and_alias(tmp_path):
    path = tmp_path / "custom.csv"
    path.write_text("timestamp,evento,paciente_id,risco,duracao,recurso\n08:00,CHEGADA,P1,VERDE,15,\n", encoding="utf-8-sig")
    assert load_csv(path) == [arrival("P1", duration=15)]


@pytest.mark.parametrize("record,message", [
    ('00:00,CHEGADA,"A"x,VERDE,1', "formato CSV inválido"),
    ("00:00,CHEGADA,A,VERDE", "Quantidade incorreta de colunas"),
])
def test_invalid_csv_reports_physical_line_after_blank_line(tmp_path, record, message):
    path = tmp_path / "custom.csv"
    path.write_text(f"timestamp,type,patient_id,risk,duration\n\n{record}\n", encoding="utf-8")
    with pytest.raises(SimulationError, match=f"CSV linha 3: {message}"):
        load_csv(path)


def test_csv_preserves_valid_quoted_patient_id_and_cli_outputs_utf8(tmp_path):
    path = tmp_path / "custom.csv"
    path.write_text('timestamp,type,patient_id,risk,duration\n00:00,CHEGADA,"João, Jr.",AZUL,1\n', encoding="utf-8")
    assert load_csv(path)[0].patient_id == "João, Jr."
    result = subprocess.run([sys.executable, "-S", "scripts/simulate_csv.py", str(path)],
                            env={**os.environ, "PYTHONIOENCODING": "ascii"}, capture_output=True, check=True)
    response = json.loads(result.stdout.decode("utf-8"))
    assert response["patients"][0]["id"] == "João, Jr."
    assert response["resources"][0]["status"] == "DISPONÍVEL"


@pytest.mark.parametrize("text", ["", "bad,header\n1,2\n", "timestamp,type\n08:00,CHEGADA_PACIENTE\n",
                                       "timestamp,type,duration\n08:00,CHEGADA_PACIENTE,no\n",
                                       "timestamp,type\n08:00,CHEGADA_PACIENTE,extra\n",
                                       "timestamp,type\n08:00\n"])
def test_bad_csv_rejected(tmp_path, text):
    path = tmp_path / "bad.csv"
    path.write_text(text, encoding="utf-8")
    with pytest.raises(SimulationError):
        load_csv(path)


def test_core_imports_without_site_packages():
    # -S impede FastAPI/Pydantic de estarem disponíveis: o motor continua funcionando.
    code = "from app.core.simulation import simulate; assert simulate([])['completed']"
    completed = subprocess.run([sys.executable, "-S", "-c", code], capture_output=True, text=True)
    assert completed.returncode == 0, completed.stderr


@pytest.mark.parametrize("seed", range(15))
@pytest.mark.parametrize("strategy", list(Strategy))
def test_random_schedules_against_independent_minute_by_minute_reference(seed, strategy):
    rng = random.Random(seed)
    n_doctors = rng.randint(1, 3)
    config = SimulationConfig(n_doctors, alpha=rng.choice([0, 0.5, 2]))
    events = [arrival(f"P{i:02d}", format_time(rng.randint(0, 20)), rng.choice(list(Risk)), rng.randint(1, 10)) for i in range(18)]
    shuffled = events.copy()
    rng.shuffle(shuffled)
    result = simulate(shuffled, config, strategy)
    pending = {e.patient_id: e for e in events}
    busy_until = [0] * n_doctors
    expected = {}
    now = 0
    while pending:
        ready = [e for e in pending.values() if parse_time(e.timestamp) <= now]
        if strategy == Strategy.FIFO:
            ready.sort(key=lambda e: (parse_time(e.timestamp), e.patient_id))
        else:
            ready.sort(key=lambda e: (-(config.base_priorities[e.risk] + config.alpha * (now - parse_time(e.timestamp))),
                                      parse_time(e.timestamp), e.patient_id))
        for index in range(n_doctors):
            if busy_until[index] <= now and ready:
                event = ready.pop(0)
                expected[event.patient_id] = (now, now + event.duration, f"MEDICO_{index + 1:02d}")
                busy_until[index] = now + event.duration
                del pending[event.patient_id]
        now += 1
        assert now < 1000
    actual = {p["id"]: (p["start_minute"], p["end_minute"], p["resource_id"]) for p in result["patients"]}
    assert actual == expected
    # Intervalos são semiabertos: novo atendimento pode iniciar no término anterior.
    for doctor in result["resources"]:
        intervals = sorted((p["start_minute"], p["end_minute"]) for p in result["patients"] if p["resource_id"] == doctor["id"])
        assert all(end <= next_start for (_, end), (next_start, _) in zip(intervals, intervals[1:]))
    assert [e["minute"] for e in result["event_history"]] == sorted(e["minute"] for e in result["event_history"])
