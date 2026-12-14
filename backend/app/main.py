from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api.compression import NegotiatedGZipMiddleware
from app.api.routes import router
from app.api.security import RequestBodyLimitMiddleware, SecurityHeadersMiddleware
from app.config import ACADEMIC_NOTICE, VERSION, cors_origins, trusted_hosts
from app.core.models import SimulationError
from app.schemas.api import HealthResponse


def create_app() -> FastAPI:
    api = FastAPI(title="PA Sob Pressão", version=VERSION, description=ACADEMIC_NOTICE)
    api.add_middleware(CORSMiddleware, allow_origins=cors_origins(), allow_credentials=False,
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type"])
    api.add_middleware(NegotiatedGZipMiddleware, minimum_size=1024, compresslevel=3)
    api.add_middleware(TrustedHostMiddleware, allowed_hosts=trusted_hosts())
    api.add_middleware(RequestBodyLimitMiddleware)
    api.add_middleware(SecurityHeadersMiddleware)

    @api.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        issues = [{"location": list(issue["loc"]), "message": issue["msg"], "type": issue["type"]}
                  for issue in exc.errors()]
        return JSONResponse(status_code=422, content={"error": {
            "code": "VALIDATION_ERROR", "message": "Entrada inválida.", "issues": issues}})

    @api.exception_handler(SimulationError)
    async def simulation_error(request, exc):
        return JSONResponse(status_code=422, content={"error": {
            "code": "SIMULATION_ERROR", "message": str(exc), "issues": []}})

    @api.exception_handler(StarletteHTTPException)
    async def http_error(request, exc):
        return JSONResponse(status_code=exc.status_code, headers=exc.headers, content={"error": {
            "code": "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR",
            "message": str(exc.detail), "issues": []}})

    @api.get("/health", response_model=HealthResponse)
    def health():
        return {"status": "ok", "version": VERSION}

    api.include_router(router)
    return api


app = create_app()
