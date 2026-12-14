from dataclasses import dataclass

from .models import Patient, PatientStatus, Risk, SimulationConfig, SimulationError


@dataclass
class _RiskCounts:
    received: int = 0
    treated: int = 0
    wait_sum: int = 0
    wait_max: int = 0
    exceeded: int = 0


def _average_wait(total: int, count: int) -> float:
    try:
        return total / count if count else 0.0
    except OverflowError as exc:
        raise SimulationError("A espera média excede o intervalo numérico dos indicadores.") from exc


def calculate_metrics(patients: list[Patient], now: int, config: SimulationConfig) -> dict:
    """Espera de todos os recebidos; pendentes são observados até o relógio final."""
    groups = {risk: _RiskCounts() for risk in Risk}
    ranking: list[tuple[int, int, str]] = []
    waiting = in_service = 0
    for patient in patients:
        wait = patient.wait(now)
        group = groups[patient.risk]
        group.received += 1
        group.treated += patient.status == PatientStatus.ATENDIDO
        group.wait_sum += wait
        group.wait_max = max(group.wait_max, wait)
        group.exceeded += wait > config.wait_limits[patient.risk]
        waiting += patient.status == PatientStatus.AGUARDANDO
        in_service += patient.status == PatientStatus.EM_ATENDIMENTO
        ranking.append((-wait, patient.arrival_minute, patient.id))

    ranking.sort()
    by_risk = {
        risk.value: {
            "received": group.received,
            "treated": group.treated,
            "average_wait_minutes": _average_wait(group.wait_sum, group.received),
            "max_wait_minutes": group.wait_max,
            "wait_limit_minutes": config.wait_limits[risk],
            "exceeded_wait_count": group.exceeded,
            "exceeded_wait_percentage": 100.0 * group.exceeded / group.received if group.received else 0.0,
        }
        for risk, group in groups.items()
    }
    received = len(patients)
    exceeded = sum(group.exceeded for group in groups.values())
    return {
        "total_received": received,
        "total_treated": sum(group.treated for group in groups.values()),
        "total_waiting": waiting,
        "total_in_service": in_service,
        "average_wait_minutes": _average_wait(sum(group.wait_sum for group in groups.values()), received),
        "max_wait_minutes": -ranking[0][0] if ranking else 0,
        "exceeded_wait_count": exceeded,
        "exceeded_wait_percentage": 100.0 * exceeded / received if received else 0.0,
        "by_risk": by_risk,
        "wait_ranking": [{"patient_id": patient_id, "wait_minutes": -negative_wait}
                         for negative_wait, _, patient_id in ranking],
    }
