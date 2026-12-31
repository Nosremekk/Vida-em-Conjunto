from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings
from app.db import cleanup_expired_refresh_tokens, get_db_connection, run_migrations
from app.errors import AppError
from app.repositories import users as users_repo
from app.routers import audio as audio_router
from app.routers import auth as auth_router
from app.routers import calendar as calendar_router
from app.routers import capsules as capsules_router
from app.routers import checklist as checklist_router
from app.routers import collections as collections_router
from app.routers import export_archive as export_archive_router
from app.routers import games as games_router
from app.routers import goals as goals_router
from app.routers import health as health_router
from app.routers import milestones as milestones_router
from app.routers import photos as photos_router
from app.routers import places as places_router
from app.routers import posts as posts_router
from app.routers import retrospectives as retrospectives_router
from app.routers import search as search_router
from app.routers import soundtrack as soundtrack_router
from app.routers import tags as tags_router
from app.routers import trips as trips_router
from app.routers import uploads as uploads_router
from app.routers import wishlist as wishlist_router
from app.routers import ws as ws_router
from app.services.auth import bootstrap_couple_users
from app.services.collections import seed_default_collections
from app.services.ntfy import NtfyService
from app.services.push import PushNotificationService
from app.ws_manager import ConnectionManager


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        app_settings.data_dir.mkdir(parents=True, exist_ok=True)
        app_settings.uploads_dir.mkdir(parents=True, exist_ok=True)
        run_migrations(app_settings.db_path)
        with get_db_connection(app_settings.db_path) as conn:
            bootstrap_couple_users(conn, app_settings)
            partner_a = users_repo.get_by_role(conn, "partner_a")
            if partner_a is not None:
                seed_default_collections(conn, partner_a["id"])
            cleanup_expired_refresh_tokens(conn)
        yield

    app = FastAPI(
        title="Diário — API Privada de Casal",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.settings = app_settings
    app.state.ws_manager = ConnectionManager()
    app.state.push_service = PushNotificationService(app_settings)
    app.state.ntfy_service = NtfyService(app_settings)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                    "details": exc.details,
                }
            },
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Dados de entrada inválidos.",
                    "details": {"errors": jsonable_encoder(exc.errors())},
                }
            },
        )

    app.include_router(health_router.router)
    app.include_router(auth_router.router)
    app.include_router(uploads_router.router)
    app.include_router(audio_router.router)
    app.include_router(collections_router.router)
    app.include_router(posts_router.router)
    app.include_router(capsules_router.router)
    app.include_router(calendar_router.router)
    app.include_router(retrospectives_router.router)
    app.include_router(export_archive_router.router)
    app.include_router(milestones_router.router)
    app.include_router(places_router.router)
    app.include_router(photos_router.router)
    app.include_router(checklist_router.router)
    app.include_router(wishlist_router.router)
    app.include_router(soundtrack_router.router)
    app.include_router(trips_router.router)
    app.include_router(tags_router.router)
    app.include_router(search_router.router)
    app.include_router(goals_router.router)
    app.include_router(games_router.router)
    app.include_router(ws_router.router)
    return app


app = create_app()
