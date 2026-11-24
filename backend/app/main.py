from __future__ import annotations

import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

APP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = APP_DIR.parent
MODEL_DIR = BACKEND_DIR / "models"
TEMPERATURE_MODEL_PATH = MODEL_DIR / "madurai_temperature_rf.joblib"
AQI_MODEL_PATH = MODEL_DIR / "madurai_aqi_rf.joblib"

LATITUDE = float(os.getenv("MADURAI_LATITUDE", "9.9252"))
LONGITUDE = float(os.getenv("MADURAI_LONGITUDE", "78.1198"))
FEATURE_TIMEZONE = os.getenv("MODEL_FEATURE_TIMEZONE", "UTC")
DISPLAY_TIMEZONE = "Asia/Kolkata"
REQUEST_TIMEOUT_SECONDS = float(os.getenv("UPSTREAM_TIMEOUT_SECONDS", "20"))
OPEN_METEO_API_KEY = os.getenv("OPEN_METEO_API_KEY", "").strip()

# Commercial deployments should use the customer endpoint and a valid API key.
# The public endpoint is retained only for local/non-commercial evaluation.
WEATHER_BASE = os.getenv(
    "OPEN_METEO_WEATHER_BASE",
    "https://customer-api.open-meteo.com/v1/forecast" if OPEN_METEO_API_KEY
    else "https://api.open-meteo.com/v1/forecast",
)
AIR_BASE = os.getenv(
    "OPEN_METEO_AIR_BASE",
    "https://customer-air-quality-api.open-meteo.com/v1/air-quality" if OPEN_METEO_API_KEY
    else "https://air-quality-api.open-meteo.com/v1/air-quality",
)

FRONTEND_ORIGINS = [
    item.strip()
    for item in os.getenv(
        "FRONTEND_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,https://rohithstation.vercel.app",
    ).split(",")
    if item.strip()
]

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("rohith_station")

app = FastAPI(
    title="Rohith Station Environmental Intelligence API",
    version="0.1.0",
    description=(
        "Environmental data connector and inference API. The temperature model "
        "is enabled when its verified joblib bundle is installed."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


def load_model(path: Path, label: str) -> tuple[Any | None, str | None]:
    if not path.exists():
        logger.warning("%s model file not found: %s", label, path)
        return None, "model_file_missing"
    try:
        bundle = joblib.load(path)
        if isinstance(bundle, dict):
            model = bundle.get("model")
            features = bundle.get("features")
            if model is None or not isinstance(features, (list, tuple)) or not features:
                raise ValueError("Expected bundle with non-empty 'model' and 'features'")
            if not callable(getattr(model, "predict", None)):
                raise ValueError("Bundle model does not expose predict()")
        else:
            model = bundle
            features = list(getattr(model, "feature_names_in_", []))
            if not features:
                raise ValueError("Estimator has no feature_names_in_; provide the original bundle")
        logger.info("Loaded %s model from %s", label, path.name)
        return {"model": model, "features": list(features), "bundle": bundle}, None
    except Exception as exc:
        logger.exception("Could not load %s model", label)
        return None, f"model_load_failed: {type(exc).__name__}: {exc}"


TEMPERATURE_MODEL, TEMPERATURE_MODEL_ERROR = load_model(
    TEMPERATURE_MODEL_PATH, "temperature"
)
AQI_MODEL, AQI_MODEL_ERROR = load_model(AQI_MODEL_PATH, "AQI")


async def get_json(url: str, params: dict[str, Any]) -> dict[str, Any]:
    if OPEN_METEO_API_KEY:
        params = {**params, "apikey": OPEN_METEO_API_KEY}
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
            payload = response.json()
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="Environmental data provider timed out") from exc
    except httpx.HTTPStatusError as exc:
        logger.error("Provider returned %s: %s", exc.response.status_code, exc.response.text[:500])
        raise HTTPException(status_code=502, detail="Environmental data provider returned an error") from exc
    except httpx.HTTPError as exc:
        logger.exception("Environmental data provider connection failed")
        raise HTTPException(status_code=502, detail="Could not reach environmental data provider") from exc
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="Environmental data provider returned invalid JSON") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=502, detail="Unexpected provider response format")
    return payload


def utc_now() -> pd.Timestamp:
    return pd.Timestamp.now(tz="UTC")


def parse_target(value: str | None) -> pd.Timestamp:
    if value:
        try:
            target = pd.Timestamp(value)
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid forecast_for timestamp") from exc
        if pd.isna(target):
            raise HTTPException(status_code=422, detail="Invalid forecast_for timestamp")
        if target.tzinfo is None:
            target = target.tz_localize(FEATURE_TIMEZONE)
        else:
            target = target.tz_convert(FEATURE_TIMEZONE)
        return target.floor("h")
    # Next complete hour in model-feature timezone.
    now = utc_now().tz_convert(FEATURE_TIMEZONE)
    return now.floor("h") + pd.Timedelta(hours=1)


async def fetch_weather_series() -> dict[str, Any]:
    params = {
        "latitude": LATITUDE,
        "longitude": LONGITUDE,
        "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m,pressure_msl",
        "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,pressure_msl",
        "past_days": 9,
        "forecast_days": 2,
        "timezone": "UTC",
        "timeformat": "iso8601",
    }
    payload = await get_json(WEATHER_BASE, params)
    hourly = payload.get("hourly") or {}
    required = ["time", "temperature_2m", "relative_humidity_2m", "wind_speed_10m"]
    missing = [name for name in required if name not in hourly]
    if missing:
        raise HTTPException(status_code=502, detail=f"Weather source omitted fields: {missing}")
    frame = pd.DataFrame({
        "time": pd.to_datetime(hourly["time"], utc=True),
        "temperature_2m": hourly["temperature_2m"],
        "relative_humidity_2m": hourly["relative_humidity_2m"],
        "wind_speed_10m": hourly["wind_speed_10m"],
        "pressure_msl": hourly.get("pressure_msl", [None] * len(hourly["time"])),
    }).set_index("time").sort_index()
    frame = frame[~frame.index.duplicated(keep="last")]
    return {"payload": payload, "frame": frame}


TEMPERATURE_LAGS = [1, 2, 3, 6, 12, 24, 48, 168]
ROLLING_WINDOWS = [3, 6, 12, 24, 168]
KNOWN_TEMPERATURE_FEATURES = [
    "hour_sin", "hour_cos", "dow_sin", "dow_cos", "doy_sin", "doy_cos",
    "temp_lag_1", "temp_lag_2", "temp_lag_3", "temp_lag_6",
    "temp_lag_12", "temp_lag_24", "temp_lag_48", "temp_lag_168",
    "temp_roll_mean_3", "temp_roll_std_3", "temp_roll_mean_6", "temp_roll_std_6",
    "temp_roll_mean_12", "temp_roll_std_12", "temp_roll_mean_24", "temp_roll_std_24",
    "temp_roll_mean_168", "temp_roll_std_168", "humidity_pct", "wind_speed_kmh",
    "humidity_lag_1", "wind_lag_1",
]


def build_temperature_features(frame: pd.DataFrame, target: pd.Timestamp) -> dict[str, float]:
    # Provider response is explicitly requested in UTC. Convert the index to the
    # configured feature timezone so cyclical time features match training assumptions.
    data = frame.copy()
    data.index = data.index.tz_convert(FEATURE_TIMEZONE)
    target = target.tz_convert(FEATURE_TIMEZONE)
    prior = data.loc[data.index < target]
    if prior.empty:
        raise HTTPException(status_code=422, detail="No historical hourly data available before forecast target")

    row_at_target = data.loc[data.index == target]
    if row_at_target.empty:
        raise HTTPException(status_code=422, detail="Forecast target hour is not available from the weather provider")
    target_row = row_at_target.iloc[0]

    features: dict[str, float] = {
        "hour_sin": float(np.sin(2 * np.pi * target.hour / 24)),
        "hour_cos": float(np.cos(2 * np.pi * target.hour / 24)),
        "dow_sin": float(np.sin(2 * np.pi * target.dayofweek / 7)),
        "dow_cos": float(np.cos(2 * np.pi * target.dayofweek / 7)),
        "doy_sin": float(np.sin(2 * np.pi * target.dayofyear / 365.25)),
        "doy_cos": float(np.cos(2 * np.pi * target.dayofyear / 365.25)),
    }

    temperatures = data["temperature_2m"]
    for lag in TEMPERATURE_LAGS:
        timestamp = target - pd.Timedelta(hours=lag)
        if timestamp not in temperatures.index or pd.isna(temperatures.loc[timestamp]):
            raise HTTPException(status_code=422, detail=f"Missing temperature history for lag {lag} hour(s)")
        features[f"temp_lag_{lag}"] = float(temperatures.loc[timestamp])

    # Rolling windows use the hours strictly BEFORE the forecast target.
    # Confirm this matches the source training script before client production use.
    for window in ROLLING_WINDOWS:
        start = target - pd.Timedelta(hours=window)
        values = temperatures.loc[(temperatures.index >= start) & (temperatures.index < target)]
        if len(values) != window or values.isna().any():
            raise HTTPException(status_code=422, detail=f"Incomplete {window}-hour temperature window")
        features[f"temp_roll_mean_{window}"] = float(values.mean())
        features[f"temp_roll_std_{window}"] = float(values.std(ddof=1))

    if pd.isna(target_row["relative_humidity_2m"]) or pd.isna(target_row["wind_speed_10m"]):
        raise HTTPException(status_code=422, detail="Forecast humidity or wind speed is missing")
    features["humidity_pct"] = float(target_row["relative_humidity_2m"])
    features["wind_speed_kmh"] = float(target_row["wind_speed_10m"])

    lag_time = target - pd.Timedelta(hours=1)
    if lag_time not in data.index:
        raise HTTPException(status_code=422, detail="Previous-hour weather row is missing")
    previous = data.loc[lag_time]
    if pd.isna(previous["relative_humidity_2m"]) or pd.isna(previous["wind_speed_10m"]):
        raise HTTPException(status_code=422, detail="Previous-hour humidity or wind data is missing")
    features["humidity_lag_1"] = float(previous["relative_humidity_2m"])
    features["wind_lag_1"] = float(previous["wind_speed_10m"])

    return features


@app.get("/")
async def root():
    return {"service": app.title, "docs": "/docs", "health": "/api/health"}


@app.get("/api/health")
async def health():
    return {
        "service": "Rohith Station API",
        "status": "running",
        "temperature_model_loaded": TEMPERATURE_MODEL is not None,
        "temperature_model_error": TEMPERATURE_MODEL_ERROR,
        "aqi_model_loaded": AQI_MODEL is not None,
        "aqi_model_error": AQI_MODEL_ERROR,
        "feature_timezone": FEATURE_TIMEZONE,
        "display_timezone": DISPLAY_TIMEZONE,
        "weather_provider_configured": bool(OPEN_METEO_API_KEY),
        "weather_provider_mode": "commercial_customer_endpoint" if OPEN_METEO_API_KEY else "public_evaluation_endpoint_only",
        "server_time_utc": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/weather/current")
async def current_weather():
    result = await fetch_weather_series()
    current = result["payload"].get("current")
    if not current:
        raise HTTPException(status_code=502, detail="Weather provider did not return current conditions")
    return {
        "location": {"name": "Madurai", "latitude": LATITUDE, "longitude": LONGITUDE},
        "source": "Open-Meteo weather model data; not a local station sensor reading",
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "provider_time": current.get("time"),
        "timezone_display": DISPLAY_TIMEZONE,
        "temperature_c": current.get("temperature_2m"),
        "humidity_pct": current.get("relative_humidity_2m"),
        "wind_speed_kmh": current.get("wind_speed_10m"),
        "pressure_msl_hpa": current.get("pressure_msl"),
        "attribution": "Weather data by Open-Meteo.com",
    }


@app.get("/api/air-quality/current")
async def current_air_quality():
    params = {
        "latitude": LATITUDE,
        "longitude": LONGITUDE,
        "current": "us_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone",
        "timezone": "UTC",
    }
    payload = await get_json(AIR_BASE, params)
    current = payload.get("current") or {}
    if not current:
        raise HTTPException(status_code=502, detail="Air-quality provider returned no current values")
    return {
        "location": "Madurai",
        "source": "Open-Meteo / CAMS model estimate; not a CPCB station observation",
        "provider_time": current.get("time"),
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "us_aqi": current.get("us_aqi"),
        "aqi_scale": "US AQI; not India's CPCB National AQI",
        "pm2_5": current.get("pm2_5"),
        "pm10": current.get("pm10"),
        "carbon_monoxide": current.get("carbon_monoxide"),
        "nitrogen_dioxide": current.get("nitrogen_dioxide"),
        "sulphur_dioxide": current.get("sulphur_dioxide"),
        "ozone": current.get("ozone"),
        "attribution": "Air-quality data by Open-Meteo / CAMS",
    }


@app.get("/api/data/current")
async def current_data():
    weather = await current_weather()
    air = await current_air_quality()
    return {"weather": weather, "air_quality": air}


@app.get("/api/predict/temperature")
async def predict_temperature(forecast_for: str | None = Query(default=None)):
    if TEMPERATURE_MODEL is None:
        raise HTTPException(status_code=503, detail="Temperature model is not installed or failed to load")

    target = parse_target(forecast_for)
    if target <= pd.Timestamp.now(tz=FEATURE_TIMEZONE).floor("h"):
        raise HTTPException(status_code=422, detail="forecast_for must be a future hour")

    weather = await fetch_weather_series()
    frame = weather["frame"]
    feature_map = build_temperature_features(frame, target)

    expected_features = TEMPERATURE_MODEL["features"]
    missing = [name for name in expected_features if name not in feature_map]
    if missing:
        raise HTTPException(status_code=422, detail={"message": "Temperature feature mapping is incomplete", "missing_features": missing})

    X = pd.DataFrame([[feature_map[name] for name in expected_features]], columns=expected_features)
    prediction = float(TEMPERATURE_MODEL["model"].predict(X)[0])
    if not np.isfinite(prediction):
        raise HTTPException(status_code=500, detail="Temperature model returned a non-finite value")

    bundle = TEMPERATURE_MODEL["bundle"]
    version = "unversioned"
    if isinstance(bundle, dict):
        version = str(bundle.get("version") or bundle.get("model_version") or version)

    previous_time = target - pd.Timedelta(hours=1)
    return {
        "model": "temperature_random_forest",
        "prediction": prediction,
        "unit": "°C",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "forecast_for_ist": target.tz_convert(DISPLAY_TIMEZONE).isoformat(),
        "data_as_of_utc": previous_time.tz_convert("UTC").isoformat(),
        "data_source": "Open-Meteo forecast endpoint; historical hourly values are provider model data, not Madurai station measurements",
        "model_version": version,
        "feature_timezone": FEATURE_TIMEZONE,
        "features_used": expected_features,
        "feature_values": feature_map,
        "validation_note": "Confirm the feature engineering and timezone against the original training script before treating this as a client-validated forecast.",
        "attribution": "Weather data by Open-Meteo.com",
    }


@app.get("/api/predict/aqi")
async def predict_aqi():
    if AQI_MODEL is None:
        raise HTTPException(
            status_code=503,
            detail="AQI ML model file is not installed. Use /api/air-quality/current for the provider's US AQI estimate; this is not an AQI ML prediction or CPCB AQI.",
        )
    raise HTTPException(
        status_code=501,
        detail="AQI model loaded, but its feature mapping has not been implemented. The AQI training feature list and training code are required before enabling predictions.",
    )


@app.post("/api/predict")
async def legacy_predict(payload: dict[str, Any]):
    """Compatibility endpoint for the earlier React dashboard."""
    model_type = payload.get("model")
    features = payload.get("features") or {}
    if model_type == "temperature":
        target = features.get("timestamp") if isinstance(features, dict) else None
        result = await predict_temperature(forecast_for=target)
        return result
    if model_type == "aqi":
        return await predict_aqi()
    raise HTTPException(status_code=422, detail="model must be 'temperature' or 'aqi'")
