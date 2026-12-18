"""DWLR telemetry ingestion (JSON & CSV), live pipeline trigger, and QC audit endpoints."""

import time
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import RoleName, get_optional_user, require_roles
from app.db.session import get_db
from app.models.domain import Alert, EvaluationRun, OfficerTicket, QCEvent, Station, User, ValidatedReading
from app.schemas.telemetry import StationFivePointAssessment, TelemetryIngestBatchRequest
from app.services.alerts.multilingual import dispatch_multilingual_alerts
from app.services.decision_support.crisis_engine import evaluate_crisis_and_generate_alert
from app.services.forecasting.forecaster import refresh_station_forecasts
from app.services.governance.workflow import create_or_update_ticket_for_alert
from app.services.hydrology.analytics import compute_station_hydrology
from app.services.ingestion.pipeline import ingest_and_qc_batch, parse_csv_rows
from app.services.policy_rag.rag_engine import PolicyRAGEngine
from app.services.realtime.sync_hub import emit_policymaker_threshold_alert, emit_sync_event

router = APIRouter(prefix="/telemetry", tags=["Telemetry & Sensor QC"])


def _run_downstream_for_stations(db: Session, qc_out: dict, start_t: float, source_label: str) -> dict:
    rag = PolicyRAGEngine()
    rag.index_policy_corpus(db)
    downstream = []
    alerts_count = 0
    tickets_count = 0
    forecasts_count = 0
    breaches_count = 0

    for st_code, summary_dict in qc_out["station_summaries"].items():
        st = db.execute(select(Station).where(Station.station_code == st_code)).scalar_one()
        hydro = compute_station_hydrology(db, st, persist=True)
        fc = refresh_station_forecasts(db, st, persist=True)
        forecasts_count += 3
        five_pt = StationFivePointAssessment(**summary_dict)
        crisis = evaluate_crisis_and_generate_alert(db, st, five_pt, hydro, fc, rag_engine=rag)

        if five_pt.genuine_depletion_flagged or crisis["risk_level"] in {"WARNING", "CRITICAL", "EMERGENCY"}:
            breaches_count += 1

        ticket_info = None
        notifs = []
        alert_title = crisis.get("alert_title")
        alert_summary = None
        if crisis["alert_id"]:
            alerts_count += 1
            al = db.get(Alert, crisis["alert_id"])
            if al:
                alert_title = al.title
                alert_summary = al.summary_en
            if al and crisis["alert_category"] != "SENSOR_FAULT":
                tkt = create_or_update_ticket_for_alert(db, station=st, alert=al)
                tickets_count += 1
                ticket_info = {"ticket_id": tkt.id, "ticket_code": tkt.ticket_code, "status": tkt.status}
                notifs = dispatch_multilingual_alerts(
                    db,
                    station=st,
                    alert=al,
                    ticket_id=tkt.id,
                    depth_m=five_pt.latest_valid_depth_m or 0.0,
                    forecasts=fc,
                    faults_filtered=five_pt.sensor_fault_count,
                    citations=crisis["policy_citations"],
                )
                cur_depth = float(five_pt.latest_valid_depth_m or 0.0)
                if cur_depth >= st.emergency_threshold_m:
                    th_label, th_val = "Emergency", st.emergency_threshold_m
                elif cur_depth >= st.critical_threshold_m:
                    th_label, th_val = "Critical", st.critical_threshold_m
                elif cur_depth >= st.warning_threshold_m:
                    th_label, th_val = "Warning", st.warning_threshold_m
                else:
                    th_label, th_val = "Watch", st.watch_threshold_m
                if cur_depth >= st.warning_threshold_m or crisis["risk_level"] in {"WARNING", "CRITICAL", "EMERGENCY"}:
                    emit_policymaker_threshold_alert(
                        station_code=st.station_code,
                        station_name=st.name,
                        district=st.district,
                        taluka=st.taluka,
                        risk_level=crisis["risk_level"],
                        observed_depth_m=cur_depth,
                        threshold_label=th_label,
                        threshold_value_m=th_val,
                        faults_filtered=five_pt.sensor_fault_count,
                        alert_id=al.id,
                        ticket_code=tkt.ticket_code,
                        summary=al.summary_en,
                        notifications=[
                            {"language_code": n.get("language_code", "en"), "message_text": n.get("message_text", "")}
                            if isinstance(n, dict)
                            else {"language_code": n.language_code, "message_text": n.message_text}
                            for n in notifs
                        ],
                    )
            elif al and crisis["alert_category"] == "SENSOR_FAULT":
                emit_sync_event(
                    "SENSOR_SPIKE_QUARANTINED",
                    actor_role="telemetry_pipeline",
                    actor_name=source_label,
                    station_code=st.station_code,
                    entity_id=al.id,
                    status="SENSOR_FAULT",
                    summary=al.summary_en,
                )
        downstream.append({
            "station_code": st_code,
            "risk_level": crisis["risk_level"],
            "crisis_status": five_pt.crisis_status,
            "alert_id": crisis["alert_id"],
            "alert_category": crisis["alert_category"],
            "alert_title": alert_title,
            "alert_summary": alert_summary,
            "triggered_thresholds": crisis.get("triggered_thresholds", []),
            "recommended_intervention": crisis.get("recommended_intervention"),
            "ticket": ticket_info,
            "notifications_count": len(notifs),
        })

    latency_ms = round((time.perf_counter() - start_t) * 1000.0, 2)
    db.add(
        EvaluationRun(
            run_type="live_stream_ingest",
            input_source=source_label,
            total_readings=qc_out["raw_inserted"] + qc_out["duplicates_skipped_idempotently"],
            faults_filtered=qc_out["faults_filtered"],
            depletion_breaches_detected=breaches_count,
            forecasts_refreshed=forecasts_count,
            alerts_triggered=alerts_count,
            tickets_created=tickets_count,
            total_latency_ms=latency_ms,
            within_60s_sla=latency_ms < 60000.0,
            stage_timings_ms={"end_to_end_ms": latency_ms},
        )
    )
    db.commit()
    csv_stations = qc_out.get("csv_stations", qc_out["stations_processed"])
    if qc_out["stations_processed"]:
        emit_sync_event(
            "TELEMETRY_INGESTED",
            actor_role="telemetry_pipeline",
            actor_name=source_label,
            station_code=",".join(qc_out.get("stations_processed", [])[:3]) or None,
            status=f"{alerts_count}_ALERTS_{tickets_count}_TICKETS",
            summary=f"Ingested telemetry for {', '.join(qc_out.get('stations_processed', []))} ({qc_out.get('valid_readings', 0)} valid, {qc_out.get('faults_filtered', 0)} faults filtered, {alerts_count} alert(s), {tickets_count} ticket(s))",
        )
    elif csv_stations:
        emit_sync_event(
            "TELEMETRY_DEDUPLICATED",
            actor_role="telemetry_pipeline",
            actor_name=source_label,
            station_code=",".join(csv_stations[:3]) or None,
            status="DEDUP_SKIPPED",
            summary=f"Already ingested {', '.join(csv_stations)} ({qc_out.get('duplicates_skipped_idempotently', 0)} duplicate rows skipped idempotently)",
        )
    return {"downstream": downstream, "total_latency_ms": latency_ms, "within_60s_sla": latency_ms < 60000.0}


@router.post("/ingest")
def ingest_json_stream(
    payload: TelemetryIngestBatchRequest,
    current_user: User = Depends(require_roles(RoleName.WATER_MANAGER, RoleName.POLICYMAKER, RoleName.RESEARCHER)),
    db: Session = Depends(get_db),
):
    t0 = time.perf_counter()
    qc_out = ingest_and_qc_batch(
        db,
        payload.readings,
        source=payload.source,
        default_timezone=payload.default_timezone,
    )
    extra = {}
    if payload.run_downstream_pipeline:
        extra = _run_downstream_for_stations(db, qc_out, t0, payload.source)
    else:
        db.commit()

    return {
        "stations_processed": qc_out["stations_processed"],
        "raw_inserted": qc_out["raw_inserted"],
        "duplicates_skipped_idempotently": qc_out["duplicates_skipped_idempotently"],
        "valid_readings": qc_out["valid_readings"],
        "faults_filtered": qc_out["faults_filtered"],
        "missing_gaps_detected": qc_out["missing_gaps_detected"],
        "normalization_errors": qc_out["normalization_errors"],
        "station_summaries": qc_out["station_summaries"],
        **extra,
    }


@router.post("/ingest-csv")
async def ingest_csv_file(
    file: UploadFile = File(...),
    source: str = Query(default="csv_upload"),
    run_downstream: bool = Query(default=True),
    current_user: User = Depends(require_roles(RoleName.WATER_MANAGER, RoleName.POLICYMAKER, RoleName.RESEARCHER)),
    db: Session = Depends(get_db),
):
    t0 = time.perf_counter()
    raw_bytes = await file.read()
    try:
        csv_text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        csv_text = raw_bytes.decode("latin-1")
    rows = parse_csv_rows(csv_text)
    if not rows:
        raise HTTPException(status_code=400, detail="CSV file contains no data rows")

    qc_out = ingest_and_qc_batch(db, rows, source=source)
    extra = _run_downstream_for_stations(db, qc_out, t0, file.filename or source) if run_downstream else {}
    if not run_downstream:
        db.commit()

    csv_stations = qc_out.get("csv_stations", qc_out["stations_processed"])
    persisted_summary = None
    existing_alerts = []
    if not qc_out["stations_processed"] and csv_stations:
        persisted_rows = db.execute(
            select(ValidatedReading.qc_status, ValidatedReading.fault_type).where(
                ValidatedReading.station_code.in_(csv_stations)
            )
        ).all()
        valid_c = sum(1 for st_val, _ in persisted_rows if st_val == "VALID")
        faults_list = sorted({ft for st_val, ft in persisted_rows if st_val != "VALID" and ft and ft != "none"})
        fault_c = sum(1 for st_val, ft in persisted_rows if st_val != "VALID" and ft and ft != "none")
        persisted_summary = {
            "total_readings": len(persisted_rows),
            "valid_readings": valid_c,
            "faults_filtered": fault_c,
            "fault_types": faults_list,
        }
        alert_rows = db.execute(
            select(Alert, Station.station_code)
            .join(Station, Alert.station_id == Station.id)
            .where(
                Station.station_code.in_(csv_stations),
                Alert.status.in_(["OPEN", "ACKNOWLEDGED", "APPROVED", "ESCALATED"]),
            )
            .order_by(Alert.triggered_at.desc())
        ).all()
        for al_row, sc in alert_rows:
            tkt_row = db.execute(
                select(OfficerTicket).where(OfficerTicket.alert_id == al_row.id)
            ).scalar_one_or_none()
            existing_alerts.append({
                "station_code": sc,
                "alert_id": al_row.id,
                "alert_category": al_row.alert_category,
                "risk_level": al_row.risk_level,
                "status": al_row.status,
                "alert_title": al_row.title,
                "alert_summary": al_row.summary_en,
                "recommended_intervention": al_row.recommended_intervention,
                "ticket": {
                    "ticket_id": tkt_row.id,
                    "ticket_code": tkt_row.ticket_code,
                    "status": tkt_row.status,
                } if tkt_row else None,
            })

    return {
        "filename": file.filename,
        "stations_processed": qc_out["stations_processed"],
        "csv_stations": csv_stations,
        "raw_inserted": qc_out["raw_inserted"],
        "duplicates_skipped_idempotently": qc_out["duplicates_skipped_idempotently"],
        "valid_readings": qc_out["valid_readings"],
        "faults_filtered": qc_out["faults_filtered"],
        "missing_gaps_detected": qc_out["missing_gaps_detected"],
        "persisted_summary": persisted_summary,
        "existing_alerts": existing_alerts,
        "station_summaries": qc_out["station_summaries"],
        **extra,
    }


@router.get("/qc-events")
def list_qc_events(
    station_code: Optional[str] = None,
    category: Optional[str] = None,
    limit: int = Query(default=100, le=1000),
    db: Session = Depends(get_db),
):
    q = select(QCEvent, Station.station_code).join(Station, QCEvent.station_id == Station.id).order_by(QCEvent.timestamp.desc()).limit(limit)
    if station_code:
        q = q.where(Station.station_code == station_code)
    if category:
        q = q.where(QCEvent.event_category == category)
    rows = db.execute(q).all()
    return [
        {
            "id": ev.id,
            "station_code": st_code,
            "timestamp": ev.timestamp.isoformat(),
            "event_category": ev.event_category,
            "fault_type": ev.fault_type,
            "qc_status": ev.qc_status,
            "sensor_fault_score": ev.sensor_fault_score,
            "depletion_score": ev.depletion_score,
            "corroboration_summary": ev.corroboration_summary,
            "explanation": ev.explanation,
            "rule_version": ev.rule_version,
        }
        for ev, st_code in rows
    ]


@router.get("/validated-readings")
def list_validated_readings(
    station_code: Optional[str] = None,
    qc_status: Optional[str] = None,
    limit: int = Query(default=200, le=2000),
    db: Session = Depends(get_db),
):
    q = select(ValidatedReading).order_by(ValidatedReading.timestamp.desc()).limit(limit)
    if station_code:
        q = q.where(ValidatedReading.station_code == station_code)
    if qc_status:
        q = q.where(ValidatedReading.qc_status == qc_status)
    rows = db.execute(q).scalars().all()
    return [
        {
            "id": r.id,
            "station_code": r.station_code,
            "timestamp": r.timestamp.isoformat(),
            "raw_value_m_bgl": r.raw_value_m_bgl,
            "validated_value_m_bgl": r.validated_value_m_bgl,
            "qc_status": r.qc_status,
            "fault_type": r.fault_type,
            "sensor_fault_score": r.sensor_fault_score,
            "depletion_score": r.depletion_score,
            "forecast_eligible": r.forecast_eligible,
            "detection_method": r.detection_method,
            "reason": r.reason,
        }
        for r in rows
    ]
