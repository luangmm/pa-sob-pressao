from math import inf

from .models import Patient, SimulationConfig


def priority_score(patient: Patient, now: int, config: SimulationConfig) -> float:
    base = config.base_priorities[patient.risk]
    wait = patient.wait(now)
    try:
        return base + config.alpha * wait
    except OverflowError:
        # O inteiro da espera pode exceder um float, mesmo se o produto couber.
        numerator, denominator = config.alpha.as_integer_ratio()
        try:
            return base + numerator * wait / denominator
        except OverflowError:
            return inf


def priority_key(patient: Patient, now: int, config: SimulationConfig) -> tuple[float, int, str]:
    # O sinal negativo faz o maior score vir primeiro na ordenação.
    return (-priority_score(patient, now, config), patient.arrival_minute, patient.id)
