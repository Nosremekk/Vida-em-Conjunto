from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.db import check_db_health
from app.dependencies import SettingsDep
from app.schemas.auth import HealthResponse

router = APIRouter(prefix="/api/v1", tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(
    response: Response,
    settings: SettingsDep,
) -> HealthResponse:
    db_ok = check_db_health(settings.db_path)
    if not db_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return HealthResponse(status="degraded", db="error")
    return HealthResponse(status="ok", db="ok")
