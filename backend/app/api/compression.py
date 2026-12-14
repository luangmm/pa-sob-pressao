from starlette.datastructures import Headers
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import Receive, Scope, Send


def _accepts_gzip(headers: Headers) -> bool:
    weights: dict[str, float] = {}
    for value in headers.getlist("accept-encoding"):
        for item in value.split(","):
            coding, *params = item.split(";")
            coding = coding.strip().lower()
            if coding not in {"gzip", "identity", "*"}:
                continue
            quality = 1.0
            for param in params:
                name, _, text = param.partition("=")
                if name.strip().lower() == "q":
                    try:
                        quality = float(text)
                    except ValueError:
                        quality = 0.0
            if not 0 <= quality <= 1:
                quality = 0.0
            weights[coding] = max(weights.get(coding, 0.0), quality)
    gzip = weights.get("gzip", weights.get("*", 0.0))
    return gzip > 0 and gzip >= weights.get("identity", 0.0)


class NegotiatedGZipMiddleware(GZipMiddleware):
    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            # O middleware do Starlette faz busca textual, inclusive em gzip;q=0.
            headers = [(key, value) for key, value in scope["headers"] if key.lower() != b"accept-encoding"]
            coding = b"gzip" if _accepts_gzip(Headers(scope=scope)) else b"identity"
            scope = {**scope, "headers": [*headers, (b"accept-encoding", coding)]}
        await super().__call__(scope, receive, send)
