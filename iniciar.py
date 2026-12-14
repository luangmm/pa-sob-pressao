"""Inicia a API e a interface locais. Apenas biblioteca padrão neste arquivo."""
from __future__ import annotations

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
BACKEND_PORT = 8000
FRONTEND_PORT = 5173


class FrontendHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; connect-src 'self' http: https:; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        super().end_headers()

    def log_message(self, format, *args):
        # Não poluir o terminal com cada arquivo estático requisitado.
        if len(args) < 2 or str(args[1]) not in {"200", "304"}:
            super().log_message(format, *args)


class StartupError(Exception):
    pass


def python_command() -> str:
    candidate = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    return str(candidate) if candidate.is_file() else sys.executable


def check_dependencies(python: str) -> None:
    expected = dict(line.strip().split("==", 1) for line in
                    (ROOT / "backend/requirements.txt").read_text(encoding="utf-8").splitlines()
                    if "==" in line and not line.lstrip().startswith("#"))
    verification = ("from importlib.metadata import version; "
                    f"expected = {expected!r}; "
                    "mismatches = [name + '==' + target + ' (instalado: ' + version(name) + ')' "
                    "for name, target in expected.items() if version(name) != target]; "
                    "assert not mismatches, 'Versões incompatíveis: ' + ', '.join(mismatches); ")
    result = subprocess.run(
        [python, "-c", verification + "import sys; from importlib.metadata import version; "
         "assert sys.version_info >= (3, 11), 'Requer Python 3.11 ou superior'; "
         "import fastapi, pydantic, uvicorn; "
         "print('Python ' + sys.version.split()[0] + ' | FastAPI ' + version('fastapi') + "
         "' | Pydantic ' + version('pydantic') + ' | Uvicorn ' + version('uvicorn'))"],
        capture_output=True, text=True,
    )
    if result.returncode:
        raise StartupError(
            "Dependências ausentes ou incompatíveis. Instale com:\n"
            "  python -m pip install -r backend/requirements.txt\n"
            "Ou siga a criação do ambiente virtual no README.md.\n" + result.stderr.strip()
        )
    print(result.stdout.strip(), flush=True)


def check_port(port: int) -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        # No Linux, TIME_WAIT de uma execução encerrada não significa porta ocupada.
        if os.name != "nt":
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        elif hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            probe.bind((HOST, port))
        except OSError as exc:
            raise StartupError(
                f"A porta {port} está ocupada ou indisponível. Encerre o programa que a utiliza "
                "ou outra execução deste projeto e tente novamente. Nenhum servidor existente foi encerrado."
            ) from exc


def wait_ready(url: str, process: subprocess.Popen, *, health: bool = False) -> None:
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise StartupError(f"O backend encerrou antes de iniciar (código {process.returncode}). Veja a mensagem acima.")
        try:
            with urllib.request.urlopen(url, timeout=0.5) as response:
                body = response.read()
                if response.status == 200 and (not health or json.loads(body).get("status") == "ok"):
                    return
        except (OSError, ValueError, urllib.error.URLError):
            pass
        time.sleep(0.1)
    raise StartupError(f"O servidor não ficou disponível em 20 segundos: {url}")


def stop_backend(process: subprocess.Popen | None) -> None:
    if process is None or process.poll() is not None:
        return
    if os.name == "nt":
        try:
            process.send_signal(signal.CTRL_BREAK_EVENT)
        except OSError:
            process.terminate()
    else:
        process.send_signal(signal.SIGINT)
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def main() -> int:
    parser = argparse.ArgumentParser(description="Inicia PA Sob Pressão (API + frontend).")
    parser.add_argument("--sem-navegador", action="store_true", help="Inicia sem abrir uma janela do navegador.")
    args = parser.parse_args()
    backend = None
    server = None
    thread = None
    def stop_signal(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop_signal)
    try:
        if not (ROOT / "backend/app/main.py").is_file() or not (ROOT / "frontend/index.html").is_file():
            raise StartupError("Projeto incompleto. Extraia toda a pasta PA-Sob-Pressao antes de iniciar.")
        python = python_command()
        check_dependencies(python)
        for port in (BACKEND_PORT, FRONTEND_PORT):
            check_port(port)
        server = ThreadingHTTPServer((HOST, FRONTEND_PORT), partial(FrontendHandler, directory=str(ROOT / "frontend")))
        server.daemon_threads = True
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        env = os.environ.copy()
        origins = [entry.strip() for entry in env.get("CORS_ORIGINS", "").split(",") if entry.strip()]
        origins.extend([f"http://127.0.0.1:{FRONTEND_PORT}", f"http://localhost:{FRONTEND_PORT}"])
        env["CORS_ORIGINS"] = ",".join(dict.fromkeys(origins))
        backend = subprocess.Popen(
            [python, "-m", "uvicorn", "app.main:app", "--host", HOST, "--port", str(BACKEND_PORT)],
            cwd=ROOT / "backend", env=env,
            creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0,
            start_new_session=os.name != "nt",
        )
        api_url = f"http://{HOST}:{BACKEND_PORT}"
        frontend_url = f"http://{HOST}:{FRONTEND_PORT}"
        wait_ready(api_url + "/health", backend, health=True)
        wait_ready(frontend_url + "/index.html", backend)
        print(f"\nPA Sob Pressão pronto!\nInterface: {frontend_url}\nAPI: {api_url}\nDocumentação da API: {api_url}/docs\nCtrl+C encerra os dois servidores.\n", flush=True)
        if not args.sem_navegador:
            try:
                if not webbrowser.open(frontend_url):
                    print("Não foi possível abrir automaticamente o navegador. Abra o endereço da interface acima.", flush=True)
            except webbrowser.Error:
                print("Abra manualmente o endereço da interface acima.", flush=True)
        while backend.poll() is None:
            time.sleep(0.2)
        raise StartupError(f"O backend encerrou inesperadamente (código {backend.returncode}).")
    except KeyboardInterrupt:
        print("\nEncerrando PA Sob Pressão...", flush=True)
        return 0
    except (StartupError, OSError) as exc:
        print(f"\nERRO: {exc}", file=sys.stderr, flush=True)
        return 1
    finally:
        stop_backend(backend)
        if server is not None:
            if thread is not None:
                server.shutdown()
                thread.join(timeout=3)
            server.server_close()
        print("Servidores encerrados.", flush=True)


if __name__ == "__main__":
    raise SystemExit(main())
