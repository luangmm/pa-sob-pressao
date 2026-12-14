import os
from urllib.parse import urlsplit

VERSION = "1.0.0"
ACADEMIC_NOTICE = "Simulação acadêmica de estruturas de dados. Não é um protocolo clínico."


def cors_origins() -> list[str]:
    defaults = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"
    origins = []
    for value in os.getenv("CORS_ORIGINS", defaults).split(","):
        candidate = value.strip().rstrip("/")
        if not candidate:
            continue
        parsed = urlsplit(candidate)
        valid = (
            parsed.scheme in {"http", "https"}
            and parsed.hostname is not None
            and parsed.username is None
            and parsed.password is None
            and parsed.path == ""
            and parsed.query == ""
            and parsed.fragment == ""
        )
        if not valid:
            raise ValueError(f"Origem CORS invalida: {candidate!r}")
        origins.append(candidate)
    if not origins:
        raise ValueError("CORS_ORIGINS deve conter ao menos uma origem valida")
    return list(dict.fromkeys(origins))


def trusted_hosts() -> list[str]:
    defaults = "127.0.0.1,localhost,testserver,[::1]"
    hosts = [value.strip() for value in os.getenv("TRUSTED_HOSTS", defaults).split(",") if value.strip()]
    if not hosts or any("/" in host or "://" in host or host == "*" for host in hosts):
        raise ValueError("TRUSTED_HOSTS contem um host invalido")
    return list(dict.fromkeys(hosts))
