ROHITH STATION - BACKEND PACKAGE
================================

WHAT THIS PACKAGE DOES
----------------------
- Moves Python ML inference off Vercel Functions to a separate FastAPI web service.
- Fetches hourly weather-provider data for Madurai.
- Builds the 28 temperature features listed in the user's Colab output.
- Calls the existing temperature joblib bundle if installed.
- Exposes current provider air-quality estimate separately from the trained AQI model.
- Provides health, weather, air quality, temperature prediction and compatibility endpoints.
- Includes Render deployment configuration and a React API client / example panel.

IMPORTANT LIMITS - READ BEFORE CLIENT PRODUCTION USE
---------------------------------------------------
1. The Colab output supplied in chat showed the temperature model's 28 feature names and one temperature .joblib file, but did NOT include the original training-script contents, the original historical weather CSV, or the trained AQI model file. Therefore this package cannot claim training/inference parity yet.
2. The temperature feature builder uses the 28 supplied feature names. It computes lag features from provider hourly temperature history and rolling windows strictly before the forecast target. This is a reasoned implementation, not yet verified against your original training code. Verify whether the training notebook used shift(1), rolling windows, ddof=1, UTC or local time, resampling, and missing-value handling before accepting forecasts for the client.
3. The AQI endpoint currently returns provider AQI separately. It does NOT claim to run your AQI Random Forest model. The AQI model file and its feature mapping were not supplied in the Colab output.
4. Open-Meteo's free/public API is for non-commercial use only. For a paid client product, get the appropriate commercial subscription/API key or use another provider whose contract permits commercial use. The package supports OPEN_METEO_API_KEY and switches to the customer API endpoints when a key is configured. Review provider terms and attribution.
5. Open-Meteo air-quality API values such as us_aqi are provider/model estimates and are NOT the official CPCB Indian National AQI. The UI labels them as US AQI.
6. The package does not yet provide persistent PostgreSQL storage, scheduled ingestion/retraining, OpenAI explanations, a live CPCB station connector, alerting, or model drift evaluation. Those require client/provider credentials and/or the missing training data and AQI artefact.
7. The original 30.9 MB temperature model file was not uploaded into this chat, so it is not included in this ZIP. You must copy your real model file into backend/models.

STEP A - PUT THIS PACKAGE INTO YOUR EXISTING PROJECT
---------------------------------------------------
1. Unzip the package.
2. Copy the complete 'backend' folder into the root of your existing rohith_station GitHub repository.
3. Copy 'render.yaml' into the root of your repository if it is not already there.
4. Copy 'frontend/apiClient.js' next to your existing RohithStationDashboard.jsx file (in your screenshots, that file was in the repository root).
5. Optionally copy 'frontend/RohithStationLivePanel.jsx' next to that dashboard. You can render it from main.jsx or use it as a panel in your existing dashboard.
6. Copy 'frontend/vercel.json' over your existing root vercel.json. This makes Vercel build the frontend only; it no longer tries to bundle the Python ML function.
7. IMPORTANT: Before removing the old root 'api' folder, first copy your model into backend/models. Then move the old 'api/predict.py' and old 'api/models' outside the Git repository as a backup, or delete them after confirming the backend copy exists. Do not leave root api/predict.py in the Vercel frontend project, because Vercel may package it as a Serverless Function and reproduce the function-size error.

STEP B - INSTALL THE REAL TEMPERATURE MODEL
-------------------------------------------
Copy your real Colab file named similar to:
  Download the trained temperature model.joblib
into:
  backend/models/
Rename it exactly to:
  madurai_temperature_rf.joblib

The model should be the dictionary bundle shown in your Colab output, containing 'model' and 'features'. The loader also supports a direct estimator only if it exposes feature_names_in_.

No fake model is included. Do not create an empty .joblib file.

STEP C - DEPLOY THE PYTHON API ON RENDER
---------------------------------------
Create a Render Web Service connected to the GitHub repository.
Use these settings:
  Root Directory: backend
  Runtime: Python
  Build Command: pip install -r requirements.txt
  Start Command: uvicorn app.main:app --host 0.0.0.0 --port $PORT
  Health Check Path: /api/health

Set environment variables:
  MODEL_FEATURE_TIMEZONE=UTC
  MADURAI_LATITUDE=9.9252
  MADURAI_LONGITUDE=78.1198
  FRONTEND_ORIGINS=https://YOUR-VERCEL-DOMAIN, http://localhost:5173
  OPEN_METEO_API_KEY=YOUR_COMMERCIAL_OPEN_METEO_KEY

The API key must be obtained from a provider plan whose licence permits the client's commercial use. Do not put this key in React, GitHub, or a public file.

STEP D - CONNECT THE VERCEL FRONTEND
------------------------------------
In Vercel Project Settings > Environment Variables, add:
  VITE_API_BASE_URL=https://YOUR-RENDER-SERVICE.onrender.com
Select Production and Preview. Save and redeploy Vercel.

Copy frontend/apiClient.js beside RohithStationDashboard.jsx. Example use:
  import { getCurrentEnvironmentalData, getTemperatureForecast } from './apiClient';

  const data = await getCurrentEnvironmentalData();
  const forecast = await getTemperatureForecast();

Or import RohithStationLivePanel from './RohithStationLivePanel' and render:
  <RohithStationLivePanel />

STEP E - TEST ENDPOINTS
-----------------------
Open these URLs after Render deployment:
  https://YOUR-RENDER-SERVICE.onrender.com/api/health
  https://YOUR-RENDER-SERVICE.onrender.com/api/weather/current
  https://YOUR-RENDER-SERVICE.onrender.com/api/air-quality/current
  https://YOUR-RENDER-SERVICE.onrender.com/api/predict/temperature
  https://YOUR-RENDER-SERVICE.onrender.com/docs

Expected:
- health should show temperature_model_loaded=true after the real joblib is added.
- current weather should return provider timestamp, temperature, humidity, wind and pressure.
- air quality displays US AQI (provider estimate), NOT CPCB Indian AQI.
- temperature forecast only succeeds if all 28 required features can be built and feature engineering matches training.
- AQI ML prediction remains unavailable until the real AQI artifact and its training feature mapping are supplied.

STEP F - VALIDATE THE MODEL BEFORE CLIENT ACCEPTANCE
--------------------------------------------------
You must compare the implementation in backend/app/main.py against the original training script:
- exact timestamp timezone during training
- hourly resampling and missing-hour handling
- whether rolling values used shift(1)
- rolling std ddof
- lag definitions
- humidity and wind feature alignment
- source/measurement type used for historical training features
- train/test temporal validation and metrics

Do not present forecast accuracy or R2/MAE/RMSE until measured on a chronological holdout or genuine subsequent observations.

PROVIDER NOTES
--------------
Open-Meteo forecast endpoint documentation:
https://open-meteo.com/en/docs
Open-Meteo air-quality endpoint documentation:
https://open-meteo.com/en/docs/air-quality-api
Commercial pricing/licensing:
https://open-meteo.com/en/pricing
Render FastAPI deployment:
https://render.com/docs/deploy-fastapi

Open-Meteo attribution is included in the API/UI response. Ensure all upstream data licensing and source attribution conditions are met.
