"""CLI sem dependências: python scripts/simulate_csv.py data/crise.csv --compare."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.models import SimulationConfig, Strategy
from app.core.simulation import compare, simulate
from app.scenarios import load_csv


def main() -> None:
    parser = argparse.ArgumentParser(description="Simula CSV sem iniciar servidor HTTP.")
    parser.add_argument("csv", type=Path)
    parser.add_argument("--doctors", type=int, default=2)
    parser.add_argument("--alpha", type=float, default=1.0)
    parser.add_argument("--strategy", choices=list(Strategy), default="PRIORIDADE")
    parser.add_argument("--compare", action="store_true")
    args = parser.parse_args()
    try:
        events = load_csv(args.csv)
        config = SimulationConfig(args.doctors, args.alpha)
        result = compare(events, config) if args.compare else simulate(events, config, args.strategy)
    except (OSError, ValueError) as exc:
        parser.exit(2, f"Erro: {exc}\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    main()
