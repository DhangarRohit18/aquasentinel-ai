"""Multilingual Crisis Alert Engine with Bhashini API, Google Translate API, & deterministic EN/MR/HI fallback."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import threading
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.domain import Alert, Notification, Station

# Extensible 22+ Indian Scheduled Languages Registry
SUPPORTED_LANGUAGES: List[Dict[str, str]] = [
    {"code": "en", "name": "English", "native": "English", "offline_template": "full"},
    {"code": "mr", "name": "Marathi", "native": "मराठी", "offline_template": "full"},
    {"code": "hi", "name": "Hindi", "native": "हिन्दी", "offline_template": "full"},
    {"code": "gu", "name": "Gujarati", "native": "ગુજરાતી", "offline_template": "bhashini_or_en_fallback"},
    {"code": "ta", "name": "Tamil", "native": "தமிழ்", "offline_template": "bhashini_or_en_fallback"},
    {"code": "te", "name": "Telugu", "native": "తెలుగు", "offline_template": "bhashini_or_en_fallback"},
    {"code": "kn", "name": "Kannada", "native": "ಕನ್ನಡ", "offline_template": "bhashini_or_en_fallback"},
    {"code": "ml", "name": "Malayalam", "native": "മലയാളം", "offline_template": "bhashini_or_en_fallback"},
    {"code": "bn", "name": "Bengali", "native": "বাংলা", "offline_template": "bhashini_or_en_fallback"},
    {"code": "or", "name": "Odia", "native": "ଓଡ଼ିଆ", "offline_template": "bhashini_or_en_fallback"},
    {"code": "pa", "name": "Punjabi", "native": "ਪੰਜਾਬੀ", "offline_template": "bhashini_or_en_fallback"},
    {"code": "as", "name": "Assamese", "native": "অসমীয়া", "offline_template": "bhashini_or_en_fallback"},
    {"code": "ur", "name": "Urdu", "native": "اردو", "offline_template": "bhashini_or_en_fallback"},
    {"code": "ks", "name": "Kashmiri", "native": "कॉशुर", "offline_template": "bhashini_or_en_fallback"},
    {"code": "kok", "name": "Konkani", "native": "कोंकणी", "offline_template": "bhashini_or_en_fallback"},
    {"code": "mai", "name": "Maithili", "native": "मैथिली", "offline_template": "bhashini_or_en_fallback"},
    {"code": "mni", "name": "Manipuri", "native": "ꯃꯩꯇꯩꯂꯣꯟ", "offline_template": "bhashini_or_en_fallback"},
    {"code": "ne", "name": "Nepali", "native": "नेपाली", "offline_template": "bhashini_or_en_fallback"},
    {"code": "sa", "name": "Sanskrit", "native": "संस्कृतम्", "offline_template": "bhashini_or_en_fallback"},
    {"code": "sat", "name": "Santali", "native": "ᱥᱟᱱᱛᱟᱲᱤ", "offline_template": "bhashini_or_en_fallback"},
    {"code": "sd", "name": "Sindhi", "native": "सिंधी", "offline_template": "bhashini_or_en_fallback"},
    {"code": "doi", "name": "Dogri", "native": "डोगरी", "offline_template": "bhashini_or_en_fallback"},
    {"code": "brx", "name": "Bodo", "native": "बड़ो", "offline_template": "bhashini_or_en_fallback"},
]

LANG_NAME_MAP = {item["code"]: item["name"] for item in SUPPORTED_LANGUAGES}

# Verified Google Translate API language codes across India's 22+ scheduled languages
GOOGLE_LANG_CODE_MAP: Dict[str, str] = {
    "en": "en",
    "mr": "mr",
    "hi": "hi",
    "gu": "gu",
    "ta": "ta",
    "te": "te",
    "kn": "kn",
    "ml": "ml",
    "bn": "bn",
    "or": "or",
    "pa": "pa",
    "as": "as",
    "ur": "ur",
    "ks": "ur",
    "kok": "gom",
    "mai": "mai",
    "mni": "mni-Mtei",
    "ne": "ne",
    "sa": "sa",
    "sat": "sat",
    "sd": "sd",
    "doi": "doi",
    "brx": "hi",
}

_TRANSLATION_CACHE: Dict[tuple[str, str], str] = {}
_CACHE_LOCK = threading.Lock()
_GTX_CLIENT: Optional[httpx.Client] = None


def _get_gtx_client() -> httpx.Client:
    global _GTX_CLIENT
    if _GTX_CLIENT is None:
        _GTX_CLIENT = httpx.Client(
            timeout=4.5,
            limits=httpx.Limits(max_connections=12, max_keepalive_connections=8),
        )
    return _GTX_CLIENT


def _try_google_translate(text_en: str, target_lang: str, source_lang: str = "en") -> tuple[Optional[str], str]:
    """Translate text via Google Cloud Translation v2 (if key set) or Google Translate GTX API."""
    clean = (text_en or "").strip()
    if not clean or target_lang == source_lang or target_lang not in GOOGLE_LANG_CODE_MAP:
        return text_en, "native"

    gt_target = GOOGLE_LANG_CODE_MAP[target_lang]
    cache_key = (gt_target, clean)
    with _CACHE_LOCK:
        cached = _TRANSLATION_CACHE.get(cache_key)
    if cached is not None:
        return cached, "cache"

    settings = get_settings()
    client = _get_gtx_client()

    # Path A: Official Google Cloud Translation v2 if API key is configured
    if settings.GOOGLE_TRANSLATE_API_KEY:
        try:
            resp = client.post(
                "https://translation.googleapis.com/language/translate/v2",
                params={"key": settings.GOOGLE_TRANSLATE_API_KEY},
                json={"q": clean, "source": source_lang, "target": gt_target, "format": "text"},
            )
            if resp.status_code == 200:
                translated = resp.json()["data"]["translations"][0]["translatedText"]
                with _CACHE_LOCK:
                    _TRANSLATION_CACHE[cache_key] = translated
                return translated, "google_cloud_v2"
        except Exception:
            pass

    # Path B: Google Translate HTTPS endpoint (zero-key default)
    try:
        resp = client.get(
            "https://translate.googleapis.com/translate_a/single",
            params={"client": "gtx", "sl": source_lang, "tl": gt_target, "dt": "t", "q": clean},
        )
        if resp.status_code == 200:
            data = resp.json()
            if isinstance(data, list) and data and isinstance(data[0], list):
                translated = "".join(seg[0] for seg in data[0] if isinstance(seg, list) and seg and seg[0])
                if translated:
                    with _CACHE_LOCK:
                        _TRANSLATION_CACHE[cache_key] = translated
                    return translated, "google_translate_api"
    except Exception:
        pass

    return None, "offline_fallback"


def translate_texts_batch(
    texts: List[str],
    target_lang: str,
    *,
    source_lang: str = "en",
) -> Dict[str, Any]:
    """Translate a batch of UI/alert strings into target_lang cleanly using Google Translate API + cache."""
    unique_texts: List[str] = []
    seen: set[str] = set()
    for t in texts:
        s = str(t or "").strip()
        if s and s not in seen and len(s) <= 1200:
            seen.add(s)
            unique_texts.append(s)

    if not unique_texts or target_lang == source_lang or target_lang not in GOOGLE_LANG_CODE_MAP:
        return {
            "target_lang": target_lang,
            "provider": "native_english" if target_lang == "en" else "unsupported_fallback",
            "translations": {t: t for t in unique_texts},
            "cached_hits": len(unique_texts),
            "api_calls": 0,
        }

    gt_target = GOOGLE_LANG_CODE_MAP[target_lang]
    translations: Dict[str, str] = {}
    to_fetch: List[str] = []
    cached_hits = 0

    with _CACHE_LOCK:
        for t in unique_texts:
            hit = _TRANSLATION_CACHE.get((gt_target, t))
            if hit is not None:
                translations[t] = hit
                cached_hits += 1
            else:
                to_fetch.append(t)

    provider_used = "cache" if cached_hits and not to_fetch else "google_translate_api"
    api_calls = 0

    if to_fetch:
        def _worker(src: str) -> tuple[str, Optional[str], str]:
            out, prov = _try_google_translate(src, target_lang, source_lang=source_lang)
            return src, out, prov

        with ThreadPoolExecutor(max_workers=6) as pool:
            for src, out, prov in pool.map(_worker, to_fetch):
                api_calls += 1
                if out:
                    translations[src] = out
                    if prov != "cache":
                        provider_used = prov
                else:
                    translations[src] = src
                    provider_used = "offline_fallback"

    return {
        "target_lang": target_lang,
        "provider": provider_used,
        "translations": translations,
        "cached_hits": cached_hits,
        "api_calls": api_calls,
    }


def _render_offline_template(
    *,
    lang: str,
    station_code: str,
    station_name: str,
    district: str,
    taluka: str,
    risk_level: str,
    depth_m: float,
    pred_7d_m: Optional[float],
    pred_1m_m: Optional[float],
    pred_6m_m: Optional[float],
    faults_filtered: int,
    citation_ref: str,
) -> tuple[str, str]:
    """Deterministic scientific templates preserving exact units, IDs, and citations."""
    f7 = f"{pred_7d_m:.2f} m_bgl" if pred_7d_m is not None else "N/A"
    f1m = f"{pred_1m_m:.2f} m_bgl" if pred_1m_m is not None else "N/A"
    f6m = f"{pred_6m_m:.2f} m_bgl" if pred_6m_m is not None else "N/A"

    if lang == "mr":
        msg = (
            f"[Jal Netra संकट सूचना | स्तर: {risk_level}] केंद्र {station_code} ({station_name}, तालुका {taluka}, जिल्हा {district}): "
            f"सत्यापित भूजल पातळी {depth_m:.2f} m_bgl पर्यंत खालावली आहे ({faults_filtered} सदोष सेन्सर नोंदी वगळल्या). "
            f"अंदाज: 7d={f7}, 1m={f1m}, 6m={f6m}. "
            f"तात्काळ कार्यवाही: उपसा नियंत्रण, सूक्ष्म सिंचन व पाझर तलाव/रिचार्ज शाफ्ट तपासणी सुरू करा. संदर्भ: {citation_ref}."
        )
        return msg, "offline_template_mr"

    if lang == "hi":
        msg = (
            f"[Jal Netra संकट चेतावनी | स्तर: {risk_level}] स्टेशन {station_code} ({station_name}, तालुका {taluka}, जिला {district}): "
            f"सत्यापित भूजल स्तर {depth_m:.2f} m_bgl पर पहुंच गया है ({faults_filtered} सेंसर त्रुटियाँ अलग की गईं). "
            f"पूर्वानुमान: 7d={f7}, 1m={f1m}, 6m={f6m}. "
            f"अनुशंसित कार्रवाई: भूजल निकासी पर नियंत्रण, सूक्ष्म सिंचाई और रिचार्ज संरचनाओं का निरीक्षण करें। संदर्भ: {citation_ref}."
        )
        return msg, "offline_template_hi"

    # English or deterministic English fallback for offline mode
    msg = (
        f"[Jal Netra Crisis Alert | Severity: {risk_level}] Station {station_code} ({station_name}, {taluka}, {district}): "
        f"Verified groundwater depth breached threshold at {depth_m:.2f} m_bgl ({faults_filtered} sensor fault(s) filtered). "
        f"Forecasts: 7d={f7}, 1m={f1m}, 6m={f6m}. "
        f"Action: Enforce extraction moderation, micro-irrigation, and aquifer recharge inspection. Policy Ref: {citation_ref}."
    )
    return msg, ("offline_template_en" if lang == "en" else "offline_english_fallback")


def _try_bhashini_translate(text_en: str, target_lang: str) -> Optional[str]:
    settings = get_settings()
    if not (settings.BHASHINI_API_KEY and settings.BHASHINI_PIPELINE_ID and target_lang != "en"):
        return None
    try:
        payload = {
            "pipelineTasks": [
                {
                    "taskType": "translation",
                    "config": {"language": {"sourceLanguage": "en", "targetLanguage": target_lang}},
                }
            ],
            "inputData": {"input": [{"source": text_en}]},
        }
        headers = {"Authorization": settings.BHASHINI_API_KEY, "Content-Type": "application/json"}
        with httpx.Client(timeout=4.0) as client:
            resp = client.post(settings.BHASHINI_API_URL, json=payload, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                return data["pipelineResponse"][0]["output"][0]["target"]
    except Exception:
        return None
    return None


def dispatch_multilingual_alerts(
    db: Session,
    *,
    station: Station,
    alert: Alert,
    ticket_id: Optional[str],
    depth_m: float,
    forecasts: Dict[str, Any],
    faults_filtered: int,
    citations: List[Dict[str, Any]],
    languages: Optional[List[str]] = None,
    allow_external_bhashini: bool = False,
) -> List[Dict[str, Any]]:
    """Generate and persist multilingual notifications (default: en, mr, hi) with offline fallback."""
    target_langs = languages or ["en", "mr", "hi"]
    horizons = forecasts.get("horizons", {})
    pred_7d = horizons.get("7d", {}).get("predicted_end_depth_m")
    pred_1m = horizons.get("1m", {}).get("predicted_end_depth_m")
    pred_6m = horizons.get("6m", {}).get("predicted_end_depth_m")

    cit_ref = (
        f"{citations[0]['document_title']} ({citations[0]['section']}, p.{citations[0]['page_number']})"
        if citations
        else "CGWB / Maharashtra Groundwater Policy Guidelines"
    )

    en_msg, _ = _render_offline_template(
        lang="en",
        station_code=station.station_code,
        station_name=station.name,
        district=station.district,
        taluka=station.taluka,
        risk_level=alert.risk_level,
        depth_m=depth_m,
        pred_7d_m=pred_7d,
        pred_1m_m=pred_1m,
        pred_6m_m=pred_6m,
        faults_filtered=faults_filtered,
        citation_ref=cit_ref,
    )

    dispatched: List[Dict[str, Any]] = []
    for lang in target_langs:
        lang_name = LANG_NAME_MAP.get(lang, lang.upper())
        provider = "offline_template"
        status = "DELIVERED"
        msg_text = en_msg

        if lang in {"en", "mr", "hi"}:
            msg_text, provider = _render_offline_template(
                lang=lang,
                station_code=station.station_code,
                station_name=station.name,
                district=station.district,
                taluka=station.taluka,
                risk_level=alert.risk_level,
                depth_m=depth_m,
                pred_7d_m=pred_7d,
                pred_1m_m=pred_1m,
                pred_6m_m=pred_6m,
                faults_filtered=faults_filtered,
                citation_ref=cit_ref,
            )
            if allow_external_bhashini and lang != "en":
                api_txt = _try_bhashini_translate(en_msg, lang)
                if api_txt:
                    msg_text = api_txt
                    provider = "bhashini_api"
                else:
                    g_txt, g_prov = _try_google_translate(en_msg, lang)
                    if g_txt:
                        msg_text = g_txt
                        provider = g_prov
        else:
            api_txt = _try_bhashini_translate(en_msg, lang) if allow_external_bhashini else None
            if api_txt:
                msg_text = api_txt
                provider = "bhashini_api"
            else:
                g_txt, g_prov = _try_google_translate(en_msg, lang) if allow_external_bhashini else (None, "offline")
                if g_txt:
                    msg_text = g_txt
                    provider = g_prov
                else:
                    msg_text = f"[Fallback EN for {lang_name} ({lang})] {en_msg}"
                    provider = "offline_english_fallback"
                    status = "FALLBACK_ENGLISH"

        notif = Notification(
            alert_id=alert.id,
            ticket_id=ticket_id,
            station_id=station.id,
            language_code=lang,
            language_name=lang_name,
            channel="dashboard_sms_whatsapp_adapter",
            translation_provider=provider,
            recipient_role="field_officer",
            message_text=msg_text,
            delivery_status=status,
        )
        db.add(notif)
        db.flush()
        dispatched.append({
            "notification_id": notif.id,
            "language_code": lang,
            "language_name": lang_name,
            "translation_provider": provider,
            "delivery_status": status,
            "message_text": msg_text,
        })

    # Non-blocking async forward to local Baileys WhatsApp Bot (0 ms impact on 60s SLA)
    def _push_baileys_bg(payload_copy: Dict[str, Any]) -> None:
        try:
            with httpx.Client(timeout=1.5) as client:
                client.post("http://127.0.0.1:3001/webhook/alert", json=payload_copy)
        except Exception:
            pass

    threading.Thread(
        target=_push_baileys_bg,
        args=({
            "station_code": station.station_code,
            "risk_level": alert.risk_level,
            "notifications": dispatched,
        },),
        daemon=True,
    ).start()

    return dispatched
