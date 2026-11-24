import React, { useCallback, useEffect, useState } from 'react';
import {
  getApiHealth,
  getCurrentEnvironmentalData,
  getTemperatureForecast,
  formatIST,
} from './apiClient';

const panel = 'rounded-3xl border border-white/10 bg-[#111A2D]/90 p-5 shadow-xl';
const label = 'text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400';
const value = 'mt-2 text-3xl font-black tracking-tight text-white';

export default function RohithStationLivePanel() {
  const [health, setHealth] = useState(null);
  const [data, setData] = useState(null);
  const [prediction, setPrediction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  const refreshData = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [healthResult, environmentalResult] = await Promise.all([
        getApiHealth(),
        getCurrentEnvironmentalData(),
      ]);
      setHealth(healthResult);
      setData(environmentalResult);
      setUpdatedAt(new Date().toISOString());
    } catch (err) {
      setError(err.message || 'Could not load environmental data.');
    } finally {
      setBusy(false);
    }
  }, []);

  const runTemperature = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await getTemperatureForecast();
      setPrediction(result);
      setUpdatedAt(new Date().toISOString());
    } catch (err) {
      setError(err.message || 'Temperature prediction failed.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    refreshData();
    const timer = window.setInterval(refreshData, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refreshData]);

  const weather = data?.weather;
  const air = data?.air_quality;
  const temperatureReady = health?.temperature_model_loaded === true;

  return (
    <section className="min-h-screen bg-[#080D1B] p-4 text-slate-100 sm:p-7">
      <div className="mx-auto max-w-6xl">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">Environmental intelligence</p>
            <h1 className="mt-2 text-3xl font-black text-white">Rohith Station</h1>
            <p className="mt-1 text-sm text-slate-400">Madurai, Tamil Nadu · Live provider data and ML inference</p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`h-2.5 w-2.5 rounded-full ${health ? 'bg-emerald-400' : 'bg-rose-400'}`} />
            <span className="text-xs text-slate-300">{health ? 'API reachable' : 'API not verified'}</span>
            <button onClick={refreshData} disabled={busy} className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50">
              {busy ? 'Loading…' : 'Refresh data'}
            </button>
          </div>
        </header>

        {error && <div role="alert" className="mb-5 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</div>}

        <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className={panel}>
            <p className={label}>Current temperature</p>
            <p className={value}>{weather?.temperature_c ?? '—'}<span className="ml-1 text-lg text-cyan-300">°C</span></p>
            <p className="mt-2 text-xs text-slate-500">Provider current value</p>
          </div>
          <div className={panel}>
            <p className={label}>Relative humidity</p>
            <p className={value}>{weather?.humidity_pct ?? '—'}<span className="ml-1 text-lg text-cyan-300">%</span></p>
            <p className="mt-2 text-xs text-slate-500">Provider current value</p>
          </div>
          <div className={panel}>
            <p className={label}>Wind speed</p>
            <p className={value}>{weather?.wind_speed_kmh ?? '—'}<span className="ml-1 text-lg text-cyan-300">km/h</span></p>
            <p className="mt-2 text-xs text-slate-500">10 m wind speed</p>
          </div>
          <div className={panel}>
            <p className={label}>Pressure</p>
            <p className={value}>{weather?.pressure_msl_hpa ?? '—'}<span className="ml-1 text-lg text-cyan-300">hPa</span></p>
            <p className="mt-2 text-xs text-slate-500">Mean sea-level pressure</p>
          </div>
        </div>

        <div className="mb-5 grid gap-4 lg:grid-cols-2">
          <div className={`${panel} border-cyan-400/20 bg-gradient-to-br from-[#12334A] to-[#111A2D]`}>
            <p className={label}>Random Forest · Temperature forecast</p>
            <p className="mt-3 text-5xl font-black text-white">{prediction ? Number(prediction.prediction).toFixed(2) : '—'}<span className="ml-2 text-xl text-cyan-300">°C</span></p>
            <p className="mt-3 text-xs text-slate-400">Forecast for: {prediction ? formatIST(prediction.forecast_for_ist) : 'Not run yet'}</p>
            <p className="mt-1 text-xs text-slate-500">Generated: {prediction ? formatIST(prediction.generated_at_utc) : 'Not run yet'}</p>
            <button onClick={runTemperature} disabled={busy || !temperatureReady} className="mt-5 w-full rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-3 font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">
              {!temperatureReady ? 'Temperature model unavailable' : busy ? 'Running…' : 'Run temperature forecast'}
            </button>
            {prediction && <p className="mt-3 break-words text-xs text-slate-500">Model: {prediction.model_version} · Source: {prediction.data_source}</p>}
          </div>

          <div className={`${panel} border-violet-400/20 bg-gradient-to-br from-[#30204D] to-[#111A2D]`}>
            <p className={label}>Current air-quality provider estimate</p>
            <p className="mt-3 text-5xl font-black text-white">{air?.us_aqi ?? '—'}<span className="ml-2 text-xl text-violet-300">US AQI</span></p>
            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <p className="text-slate-300">PM2.5 <strong className="ml-2 text-white">{air?.pm2_5 ?? '—'}</strong></p>
              <p className="text-slate-300">PM10 <strong className="ml-2 text-white">{air?.pm10 ?? '—'}</strong></p>
              <p className="text-slate-300">Ozone <strong className="ml-2 text-white">{air?.ozone ?? '—'}</strong></p>
              <p className="text-slate-300">NO₂ <strong className="ml-2 text-white">{air?.nitrogen_dioxide ?? '—'}</strong></p>
            </div>
            <p className="mt-5 text-xs leading-5 text-amber-200/80">This is a provider's US AQI model estimate, not a CPCB Indian National AQI station reading or your trained AQI model output.</p>
          </div>
        </div>

        <div className={panel}>
          <p className="font-bold text-white">Data provenance & service status</p>
          <div className="mt-3 grid gap-2 text-xs text-slate-400 sm:grid-cols-2">
            <p>Weather provider time: {weather?.provider_time || 'Unavailable'}</p>
            <p>Data retrieved: {updatedAt ? formatIST(updatedAt) : 'Not available'}</p>
            <p>Temperature model loaded: {String(health?.temperature_model_loaded ?? false)}</p>
            <p>AQI ML model loaded: {String(health?.aqi_model_loaded ?? false)}</p>
          </div>
          <p className="mt-4 text-xs text-slate-500">Weather data by Open-Meteo. Provider model data is not the same as a local monitoring-station observation. Commercial deployment requires an appropriate data-provider licence.</p>
        </div>
      </div>
    </section>
  );
}
