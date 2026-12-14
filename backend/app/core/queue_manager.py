from collections import deque
import heapq

from .models import Patient, Risk, SimulationConfig, SimulationError, Strategy
from .priority import priority_key


class QueueManager:
    """Mantém pacientes aguardando em um deque FIFO ou em min-heaps por risco."""

    def __init__(self, strategy: Strategy, config: SimulationConfig):
        self.strategy = Strategy(strategy)
        self.config = config
        self._fifo: deque[str] = deque()
        self._by_risk: dict[Risk, list[tuple[int, str]]] = {risk: [] for risk in Risk}
        self._waiting: dict[str, Patient] = {}

    def __len__(self) -> int:
        return len(self._waiting)

    def add(self, patient: Patient) -> None:
        if patient.id in self._waiting:
            raise SimulationError(f"Paciente já está na fila: {patient.id}.")
        if self.strategy == Strategy.FIFO:
            if self._fifo:
                previous = self._waiting[self._fifo[-1]]
                if (patient.arrival_minute, patient.id) < (previous.arrival_minute, previous.id):
                    raise SimulationError("FIFO exige chegadas ordenadas por horário e ID.")
            self._fifo.append(patient.id)
        else:
            heapq.heappush(self._by_risk[patient.risk], (patient.arrival_minute, patient.id))
        self._waiting[patient.id] = patient

    def pop(self, now: int) -> Patient | None:
        if not self._waiting:
            return None
        if self.strategy == Strategy.FIFO:
            return self._waiting.pop(self._fifo.popleft())
        # No mesmo risco, a chegada mais antiga tem espera pelo menos igual.
        # Como alpha é não negativo, só o topo de cada heap disputa a seleção.
        candidates = (self._waiting[heap[0][1]] for heap in self._by_risk.values() if heap)
        patient = min(candidates, key=lambda p: priority_key(p, now, self.config))
        heapq.heappop(self._by_risk[patient.risk])
        return self._waiting.pop(patient.id)

    def ordered_ids(self, now: int) -> list[str]:
        if self.strategy == Strategy.FIFO:
            return list(self._fifo)
        return [p.id for p in sorted(self._waiting.values(), key=lambda p: priority_key(p, now, self.config))]
