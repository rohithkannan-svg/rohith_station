
import os
import json
import math
import logging
from pathlib import Path
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler

import joblib
import numpy as np
import pandas as pd

# =====================================================
# ROHITH STATION - PRODUCTION API CONFIGURATION
# =====================================================

# Preserve the existing API's UTC feature calculation
# until the original model training timezone is verified.
FEATURE_TIMEZONE = os.getenv(
    "MODEL_FEATURE_TIMEZONE", "UTC"
)

# Madurai / India dashboard display timezone
DISPLAY_TIMEZONE = "Asia/Kolkata"

MAX_BODY_SIZE = 64 * 1024

logging.basicConfig(level=logging.INFO)

MODEL_DIR = Path(__file__).resolve().parent / "models"

# =====================================================
# LOAD MODELS INDEPENDENTLY
# =====================================================

def load_model(filename):
    path = MODEL_DIR / filename

    if not path.is_file():
        logging.error("Missing model: %s", filename)
        return None

    try:
        bundle = joblib.load(path)

        if not isinstance(bundle, dict):
            raise ValueError("Invalid model bundle")

        if "model" not in bundle or "features" not in bundle:
            raise ValueError(
                "Model bundle must contain model and features"
            )

        if not isinstance(bundle["features"], (list, tuple)):
            raise ValueError("Invalid feature list")

        if not bundle["features"]:
            raise ValueError("Empty feature list")

        if not callable(getattr(bundle["model"], "predict", None)):
            raise ValueError("Model does not support predict()")

        logging.info("Model loaded: %s", filename)
        return bundle

    except Exception:
        logging.exception("Model loading failed: %s", filename)
        return None


TEMP_MODEL = load_model(
    "madurai_temperature_rf.joblib"
)

AQI_MODEL = load_model(
    "madurai_aqi_rf.joblib"
)

# =====================================================
# TIMEZONE HANDLING
# =====================================================

def parse_target_time(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("A valid timestamp is required")

    try:
        target = pd.Timestamp(value)
    except Exception as exc:
        raise ValueError("Invalid timestamp") from exc

    if pd.isna(target):
        raise ValueError("Invalid timestamp")

    if target.tzinfo is None:
        target = target.tz_localize(FEATURE_TIMEZONE)
    else:
        target = target.tz_convert(FEATURE_TIMEZONE)

    return target


# =====================================================
# MODEL FEATURE ENGINEERING
# Must match original model training procedure
# =====================================================

def build_time_features(input_features, model_type):

    row = dict(input_features)

    target_field = (
        "timestamp"
        if model_type == "temperature"
        else "date"
    )

    if target_field not in row:
        raise ValueError(
            f"Missing required field: {target_field}"
        )

    target = parse_target_time(row[target_field])

    if model_type == "temperature":

        row["hour_sin"] = np.sin(
            2 * np.pi * target.hour / 24
        )

        row["hour_cos"] = np.cos(
            2 * np.pi * target.hour / 24
        )

    row["dow_sin"] = np.sin(
        2 * np.pi * target.dayofweek / 7
    )

    row["dow_cos"] = np.cos(
        2 * np.pi * target.dayofweek / 7
    )

    row["doy_sin"] = np.sin(
        2 * np.pi * target.dayofyear / 365.25
    )

    row["doy_cos"] = np.cos(
        2 * np.pi * target.dayofyear / 365.25
    )

    return row, target


# =====================================================
# JSON RESPONSE
# =====================================================

def send_json(handler, status, payload):

    handler.send_response(status)

    handler.send_header(
        "Content-Type",
        "application/json; charset=utf-8"
    )

    handler.send_header(
        "Cache-Control",
        "no-store"
    )

    handler.end_headers()

    handler.wfile.write(
        json.dumps(
            payload,
            allow_nan=False
        ).encode("utf-8")
    )


# =====================================================
# ROHITH STATION API
# =====================================================

class handler(BaseHTTPRequestHandler):

    # -------------------------------------------------
    # HEALTH CHECK
    # GET /api/predict
    # -------------------------------------------------

    def do_GET(self):

        send_json(self, 200, {

            "service": "Rohith Station ML API",

            "status": "running",

            "feature_timezone": FEATURE_TIMEZONE,

            "display_timezone": DISPLAY_TIMEZONE,

            "models": {
                "temperature": TEMP_MODEL is not None,
                "aqi": AQI_MODEL is not None
            },

            "server_time_utc": datetime.now(
                timezone.utc
            ).isoformat()

        })

    # -------------------------------------------------
    # PREDICTION
    # POST /api/predict
    # -------------------------------------------------

    def do_POST(self):

        # Read request safely
        try:
            content_length = int(
                self.headers.get("Content-Length", "0")
            )
        except ValueError:
            send_json(self, 400, {
                "error": "Invalid content length"
            })
            return

        if content_length <= 0:
            send_json(self, 400, {
                "error": "Empty request body"
            })
            return

        if content_length > MAX_BODY_SIZE:
            send_json(self, 413, {
                "error": "Request too large"
            })
            return

        try:
            body = self.rfile.read(content_length)

            data = json.loads(
                body.decode("utf-8")
            )

        except Exception:
            send_json(self, 400, {
                "error": "Invalid JSON"
            })
            return

        if not isinstance(data, dict):
            send_json(self, 400, {
                "error": "Request must be a JSON object"
            })
            return

        model_type = data.get("model")
        input_features = data.get("features")

        # Validate model selection
        if model_type not in ("temperature", "aqi"):
            send_json(self, 400, {
                "error": "Select temperature or aqi"
            })
            return

        if not isinstance(input_features, dict):
            send_json(self, 400, {
                "error": "Features must be an object"
            })
            return

        # Select model independently
        if model_type == "temperature":
            bundle = TEMP_MODEL
            unit = "degree C"
        else:
            bundle = AQI_MODEL
            unit = "AQI index"

        if bundle is None:
            send_json(self, 503, {
                "error": "Selected ML model unavailable",
                "model": model_type
            })
            return

        try:

            # Generate input features
            row, target_time = build_time_features(
                input_features,
                model_type
            )

            features = list(bundle["features"])

            # Reject missing features
            missing = [
                feature
                for feature in features
                if feature not in row
            ]

            if missing:
                send_json(self, 422, {
                    "error": "Missing required model features",
                    "missing_features": missing,
                    "model": model_type
                })
                return

            # Build model input in training column order
            X = pd.DataFrame(
                [[row[name] for name in features]],
                columns=features
            )

            # Reject invalid feature values
            for column in X.columns:

                value = X.iloc[0][column]

                if pd.isna(value):
                    send_json(self, 422, {
                        "error": "Null feature value",
                        "feature": column
                    })
                    return

                if isinstance(
                    value,
                    (int, float, np.number)
                ):
                    if not math.isfinite(float(value)):
                        send_json(self, 422, {
                            "error": "Non-finite feature value",
                            "feature": column
                        })
                        return

            # Execute ML prediction
            raw_prediction = bundle["model"].predict(X)[0]

            prediction = float(raw_prediction)

            if not math.isfinite(prediction):
                raise ValueError(
                    "Model returned invalid prediction"
                )

            if model_type == "aqi":
                prediction = max(0.0, prediction)

            # Server-generated UTC timestamp
            generated_at = datetime.now(
                timezone.utc
            ).isoformat()

            # Version metadata
            model_version = str(
                bundle.get("version")
                or bundle.get("model_version")
                or "unversioned"
            )

            # Forecast target displayed in IST
            forecast_for = target_time.tz_convert(
                DISPLAY_TIMEZONE
            ).isoformat()

            result = {

                "prediction": prediction,

                "unit": unit,

                "model": model_type,

                "model_version": model_version,

                "generated_at": generated_at,

                "forecast_for": forecast_for,

                "data_as_of": None,

                "data_source": "request_payload",

                "data_freshness": "not_verified",

                "feature_timezone": FEATURE_TIMEZONE,

                "display_timezone": DISPLAY_TIMEZONE,

                "features_used": features

            }

            logging.info(
                "Prediction completed: %s, version=%s",
                model_type,
                model_version
            )

            send_json(self, 200, result)

        except ValueError as exc:

            send_json(self, 422, {
                "error": str(exc)
            })

        except Exception:

            logging.exception(
                "Prediction failed: %s",
                model_type
            )

            send_json(self, 500, {
                "error": "Prediction failed. Check server logs."
            })

    # -------------------------------------------------
    # OPTIONS
    # -------------------------------------------------

    def do_OPTIONS(self):

        self.send_response(204)
        self.end_headers()
