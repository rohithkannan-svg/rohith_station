
import os
import json
import joblib
import pandas as pd
import numpy as np
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

# Load pre-trained models on startup (Paths are relative to project root in Vercel environment)
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMP_MODEL_PATH = os.path.join(BASE_DIR, "public", "models", "madurai_temperature_rf.joblib")
AQI_MODEL_PATH = os.path.join(BASE_DIR, "public", "models", "madurai_aqi_rf.joblib")

try:
    temp_bundle = joblib.load(TEMP_MODEL_PATH)
    aqi_bundle = joblib.load(AQI_MODEL_PATH)
except Exception as e:
    temp_bundle = None
    aqi_bundle = None
    print(f"Error loading models: {e}")

def add_time_features(df, timestamp_col, hourly=True):
    t = pd.to_datetime(df[timestamp_col])
    if hourly:
        df["hour_sin"] = np.sin(2 * np.pi * t.dt.hour / 24)
        df["hour_cos"] = np.cos(2 * np.pi * t.dt.hour / 24)
    df["dow_sin"] = np.sin(2 * np.pi * t.dt.dayofweek / 7)
    df["dow_cos"] = np.cos(2 * np.pi * t.dt.dayofweek / 7)
    df["doy_sin"] = np.sin(2 * np.pi * t.dt.dayofyear / 365.25)
    df["doy_cos"] = np.cos(2 * np.pi * t.dt.dayofyear / 365.25)
    return df

class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        # Parse request body
        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length).decode('utf-8')
        
        try:
            data = json.loads(body)
        except Exception:
            self.send_error(400, "Invalid JSON body")
            return
            
        target_model = data.get("model", "temperature") # 'temperature' or 'aqi'
        input_features = data.get("features", {})
        
        if temp_bundle is None or aqi_bundle is None:
            self.send_response(500)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Models not initialized successfully on host"}).encode())
            return

        # Prepare input features as a pandas DataFrame matching exact layout training columns
        df = pd.DataFrame([input_features])
        
        # Dynamically inject required date/time sin-cos cyclic transforms if present
        if "timestamp" in input_features and target_model == "temperature":
            df = add_time_features(df, "timestamp", hourly=True)
        elif "date" in input_features and target_model == "aqi":
            df = add_time_features(df, "date", hourly=False)
            
        try:
            if target_model == "temperature":
                model = temp_bundle["model"]
                features_list = temp_bundle["features"]
                # Fill any missing values with 0/reasonable defaults to prevent model crash
                for feat in features_list:
                    if feat not in df.columns:
                        df[feat] = 0.0
                prediction = model.predict(df[features_list])[0]
                result = {"prediction": float(prediction), "unit": "degree C"}
            else:
                model = aqi_bundle["model"]
                features_list = aqi_bundle["features"]
                for feat in features_list:
                    if feat not in df.columns:
                        df[feat] = 0.0
                prediction = model.predict(df[features_list])[0]
                result = {"prediction": float(max(0, prediction)), "unit": "AQI index"}
                
            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            # Enable CORS for the frontend
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps(result).encode())
            
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(e)}).encode())

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
