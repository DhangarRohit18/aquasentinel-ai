"""Cross-dashboard real-time synchronization hub (WebSocket + Firebase RTDB SSE pulse)."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from threading import Lock, Thread
from typing import Any, Dict, List, Optional, Set
import uuid

from fastapi import WebSocket
import httpx

from app.core.config import IS_VERCEL, get_settings

logger = logging.getLogger(__name__)


class SyncConnectionManager:
    """Thread-safe WebSocket manager pushing cross-role events to open dashboards."""

    def __init__(self) -> None:
        self._connections: Set[WebSocket] = set()
        self._lock = Lock()
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        try:
            self._loop = asyncio.get_running_loop()
        except RuntimeError:
            pass
        with self._lock:
            self._connections.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        with self._lock:
            self._connections.discard(ws)

    async def _send_all(self, payload: Dict[str, Any]) -> None:
        with self._lock:
            targets = list(self._connections)
        dead: List[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        if dead:
            with self._lock:
                for ws in dead:
                    self._connections.discard(ws)

    def broadcast(self, payload: Dict[str, Any]) -> None:
        with self._lock:
            if not self._connections:
                return
            loop = self._loop
        if loop is None or loop.is_closed():
            return
        try:
            running = None
            try:
                running = asyncio.get_running_loop()
            except RuntimeError:
                running = None
            if running is loop:
                loop.create_task(self._send_all(payload))
            else:
                asyncio.run_coroutine_threadsafe(self._send_all(payload), loop)
        except Exception:
            pass


sync_manager = SyncConnectionManager()


def _push_firebase_dashboard_sync(url: str, payload: Dict[str, Any]) -> None:
    try:
        httpx.put(url, json=payload, timeout=2.0)
    except Exception as exc:
        logger.debug("Non-blocking Firebase dashboard sync skipped/failed: %s", exc)


def emit_sync_event(
    event_type: str,
    *,
    actor_role: Optional[str] = None,
    actor_name: Optional[str] = None,
    station_code: Optional[str] = None,
    entity_id: Optional[str] = None,
    status: Optional[str] = None,
    summary: str = "",
    target_roles: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Emit a real-time sync pulse over WebSocket + Firebase RTDB without blocking API response."""
    payload: Dict[str, Any] = {
        "event_id": f"sync_{uuid.uuid4().hex[:12]}",
        "event_type": event_type,
        "actor_role": actor_role or "system",
        "actor_name": actor_name or "System Pipeline",
        "station_code": station_code,
        "entity_id": entity_id,
        "status": status,
        "summary": summary or f"{event_type.replace('_', ' ')}",
        "target_roles": target_roles or ["policymaker", "water_manager", "field_officer", "researcher"],
        "triggered_at": datetime.now(timezone.utc).isoformat(),
    }

    sync_manager.broadcast(payload)

    settings = get_settings()
    if settings.FIREBASE_REALTIME_SYNC_ENABLED and settings.FIREBASE_DATABASE_URL and settings.APP_ENV != "test":
        endpoint = f"{settings.FIREBASE_DATABASE_URL.rstrip('/')}/aquasentinel/dashboard_sync.json"
        Thread(target=_push_firebase_dashboard_sync, args=(endpoint, payload), daemon=True).start()

    return payload


def emit_policymaker_threshold_alert(
    *,
    station_code: str,
    station_name: str,
    district: str,
    taluka: str,
    risk_level: str,
    observed_depth_m: float,
    threshold_label: str,
    threshold_value_m: float,
    faults_filtered: int,
    alert_id: str,
    ticket_code: Optional[str],
    summary: str,
    notifications: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Send a dedicated Policymaker threshold-breach message across WebSocket, Firebase RTDB, and local WhatsApp webhook."""
    margin_m = round(observed_depth_m - threshold_value_m, 2)
    msg_payload: Dict[str, Any] = {
        "event_id": f"pm_alert_{uuid.uuid4().hex[:12]}",
        "event_type": "POLICYMAKER_THRESHOLD_BREACH",
        "actor_role": "telemetry_pipeline",
        "actor_name": "QC Crisis Engine",
        "station_code": station_code,
        "station_name": station_name,
        "district": district,
        "taluka": taluka,
        "risk_level": risk_level,
        "observed_depth_m": round(observed_depth_m, 2),
        "threshold_label": threshold_label,
        "threshold_value_m": round(threshold_value_m, 2),
        "breach_margin_m": margin_m,
        "faults_filtered": faults_filtered,
        "alert_id": alert_id,
        "ticket_code": ticket_code,
        "status": risk_level,
        "message": (
            f"REAL SPIKE BREACH ({risk_level}) at {station_code} ({station_name}, {taluka}): "
            f"Verified water depth {observed_depth_m:.2f} m_bgl exceeded {threshold_label} threshold "
            f"({threshold_value_m:.1f} m) by +{margin_m:.2f} m ({faults_filtered} sensor fault(s) filtered). "
            f"Policymaker approval requested."
        ),
        "summary": summary,
        "triggered_at": datetime.now(timezone.utc).isoformat(),
    }

    sync_manager.broadcast(msg_payload)
    settings = get_settings()
    if settings.FIREBASE_REALTIME_SYNC_ENABLED and settings.FIREBASE_DATABASE_URL and settings.APP_ENV != "test":
        pm_url = f"{settings.FIREBASE_DATABASE_URL.rstrip('/')}/aquasentinel/policymaker_alerts.json"
        Thread(target=_push_firebase_dashboard_sync, args=(pm_url, msg_payload), daemon=True).start()
        if not IS_VERCEL and notifications is not None:
            wa_payload = {
                "station_code": station_code,
                "risk_level": risk_level,
                "fallback_text": msg_payload["message"],
                "notifications": notifications,
            }
            Thread(
                target=_push_firebase_dashboard_sync,
                args=("http://127.0.0.1:3001/webhook/alert", wa_payload),
                daemon=True,
            ).start()

    return msg_payload
