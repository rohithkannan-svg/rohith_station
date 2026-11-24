
import React, { useState } from 'react';

const localDateTime = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const getAQI = (value) => {
  if (value <= 50) return { label: 'Good', color: 'text-green-300', bg: 'bg-green-400/10', border: 'border-green-400/20' };
  if (value <= 100) return { label: 'Satisfactory', color: 'text-lime-300', bg: 'bg-lime-400/10', border: 'border-lime-400/20' };
  if (value <= 200) return { label: 'Moderate', color: 'text-yellow-300', bg: 'bg-yellow-400/10', border: 'border-yellow-400/20' };
  if (value <= 300) return { label: 'Poor', color: 'text-orange-300', bg: 'bg-orange-400/10', border: 'border-orange-400/20' };
  if (value <= 400) return { label: 'Very Poor', color: 'text-red-300', bg: 'bg-red-400/10', border: 'border-red-400/20' };
  return { label: 'Severe', color: 'text-rose-300', bg: 'bg-rose-400/10', border: 'border-rose-400/20' };
};

function TrendChart({ title, items, unit, color }) {
  const values = [...items].reverse();
  const max = Math.max(...values.map(x => Math.abs(x.value)), 1);

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-white">{title}</p>
          <p className="mt-1 text-xs text-slate-500">Actual successful model runs</p>
        </div>
        <span className="rounded-lg bg-white/5 px-3 py-1 text-xs text-slate-400">
          {items.length} runs
        </span>
      </div>

      {values.length === 0 ? (
        <div className="mt-5 flex h-28 items-center justify-center rounded-xl border border-dashed border-white/10 text-center text-xs text-slate-500">
          Run a forecast to start building your chart
        </div>
      ) : (
        <>
          <div className="mt-6 flex h-28 items-end gap-2">
            {values.map((item, i) => (
              <div key={item.id} className="group flex flex-1 flex-col items-center justify-end">
                <span className="mb-2 text-[10px] text-slate-400 opacity-0 transition group-hover:opacity-100">
                  {Number(item.value).toFixed(1)}
                </span>
                <div
                  className={`w-full rounded-t-md ${color} transition-all`}
                  style={{ height: `${Math.max(12, Math.abs(item.value) / max * 78)}px` }}
                  title={`${item.value}${unit}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-3 flex justify-between text-[10px] text-slate-500">
            <span>Oldest run</span>
            <span>Latest run</span>
          </div>
        </>
      )}
    </div>
  );
}

export default function RohithStationDashboard() {
  const [loading, setLoading] = useState({ temperature: false, aqi: false });
  const [apiStatus, setApiStatus] = useState('idle');
  const [error, setError] = useState('');

  const [temperatureTarget, setTemperatureTarget] = useState(localDateTime());
  const [aqiTarget, setAqiTarget] = useState(new Date().toISOString().slice(0, 10));
  const [stations, setStations] = useState('1');

  const [predictions, setPredictions] = useState({
    temperature: null,
    aqi: null
  });

  const [history, setHistory] = useState([]);

  const runForecast = async (modelType) => {
    setLoading(prev => ({ ...prev, [modelType]: true }));
    setError('');
    setApiStatus('checking');

    try {
      const features = modelType === 'temperature'
        ? { timestamp: new Date(temperatureTarget).toISOString() }
        : {
            date: new Date(`${aqiTarget}T00:00:00`).toISOString(),
            number_of_monitoring_stations: Number(stations)
          };

      const response = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelType,
          features
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || data.message || `API returned ${response.status}`);
      }

      const value = Number(data.prediction);

      if (!Number.isFinite(value)) {
        throw new Error(data.error || 'The API did not return a valid numeric prediction.');
      }

      const result = {
        value,
        unit: modelType === 'temperature' ? '°C' : '',
        time: new Date().toLocaleString(),
        target: modelType === 'temperature' ? temperatureTarget : aqiTarget
      };

      const id = `${Date.now()}-${modelType}`;

      setPredictions(prev => ({ ...prev, [modelType]: result }));

      setHistory(prev => [{
        id,
        model: modelType,
        value,
        time: result.time
      }, ...prev].slice(0, 20));

      setApiStatus('online');
    } catch (err) {
      setApiStatus('error');
      setError(err.message || 'Prediction failed. Check the API logs.');
    } finally {
      setLoading(prev => ({ ...prev, [modelType]: false }));
    }
  };

  const tempHistory = history.filter(x => x.model === 'temperature');
  const aqiHistory = history.filter(x => x.model === 'aqi');
  const aqiStatus = predictions.aqi ? getAQI(predictions.aqi.value) : null;

  const statusLabel = {
    idle: 'Awaiting first forecast',
    checking: 'Running inference...',
    online: 'API responded successfully',
    error: 'API request failed'
  }[apiStatus];

  return (
    <div className="min-h-screen bg-[#080D1B] text-slate-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-40 h-96 w-96 rounded-full bg-blue-600/10 blur-[110px]" />
        <div className="absolute right-0 top-20 h-96 w-96 rounded-full bg-purple-600/10 blur-[120px]" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-cyan-500/10 blur-[110px]" />
      </div>

      <div className="relative mx-auto flex max-w-[1500px]">
        {/* Sidebar */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-white/10 bg-[#0C1224]/90 p-6 lg:flex">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 text-xl font-black text-white shadow-lg shadow-blue-500/20">
              R
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">ROHITH STATION</h1>
              <p className="text-[10px] tracking-[0.22em] text-cyan-300">ENVIRONMENT AI</p>
            </div>
          </div>

          <p className="mb-3 mt-12 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
            Workspace
          </p>

          <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/10 px-4 py-3 text-sm font-semibold text-cyan-200">
            ◈ &nbsp; Overview
          </div>

          <div className="mt-3 rounded-xl px-4 py-3 text-sm text-slate-400">
            ◉ &nbsp; ML Predictions
          </div>
          <div className="rounded-xl px-4 py-3 text-sm text-slate-400">
            ▥ &nbsp; Model Analytics
          </div>
          <div className="rounded-xl px-4 py-3 text-sm text-slate-400">
            ◷ &nbsp; Run History
          </div>

          <div className="mt-auto rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-xs font-semibold text-white">Intelligence Engine</p>
            <p className="mt-2 text-xs leading-5 text-slate-400">
              Random Forest regression models for temperature and air quality.
            </p>
            <div className="mt-4 flex items-center gap-2 text-xs text-cyan-300">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              2 model endpoints configured
            </div>
          </div>
        </aside>

        {/* Main */}
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
          {/* Header */}
          <header className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
                <span>✦</span> Environmental intelligence platform
              </div>
              <h2 className="text-3xl font-black tracking-tight sm:text-4xl">
                Mission <span className="bg-gradient-to-r from-cyan-300 via-blue-400 to-purple-400 bg-clip-text text-transparent">Control</span>
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Madurai, Tamil Nadu · Temperature & Air Quality Intelligence
              </p>
            </div>

            <div className="flex items-center gap-3 self-start rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 sm:self-auto">
              <span className={`h-2.5 w-2.5 rounded-full ${
                apiStatus === 'online' ? 'bg-emerald-400' :
                apiStatus === 'error' ? 'bg-rose-400' :
                apiStatus === 'checking' ? 'animate-pulse bg-amber-400' : 'bg-slate-500'
              }`} />
              <div>
                <p className="text-xs font-semibold text-white">SYSTEM STATUS</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{statusLabel}</p>
              </div>
            </div>
          </header>

          {/* KPI row */}
          <section className="mb-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: 'ML MODELS', value: '02', note: 'Temperature + AQI', icon: '◈', color: 'text-cyan-300' },
              { label: 'SUCCESSFUL RUNS', value: String(history.length).padStart(2, '0'), note: 'This browser session', icon: '↗', color: 'text-emerald-300' },
              { label: 'API ENDPOINTS', value: '02', note: 'Forecast services', icon: '⌘', color: 'text-violet-300' },
              { label: 'LATEST RUN', value: history.length ? 'Active' : 'Waiting', note: history[0]?.time || 'No forecasts yet', icon: '◷', color: 'text-orange-300' }
            ].map(item => (
              <div key={item.label} className="rounded-2xl border border-white/10 bg-[#111A2D]/80 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold tracking-[0.15em] text-slate-500">{item.label}</p>
                  <span className={`text-xl ${item.color}`}>{item.icon}</span>
                </div>
                <p className="mt-3 text-2xl font-black text-white">{item.value}</p>
                <p className="mt-1 truncate text-[11px] text-slate-500">{item.note}</p>
              </div>
            ))}
          </section>

          {/* Forecast cards */}
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-white">Prediction Centre</h3>
              <p className="mt-1 text-xs text-slate-500">Generate forecasts using your trained models</p>
            </div>
            <span className="rounded-lg border border-white/10 px-3 py-1.5 text-[10px] font-semibold tracking-wider text-slate-400">
              RANDOM FOREST
            </span>
          </div>

          <section className="mb-7 grid gap-5 xl:grid-cols-2">
            {/* Temperature */}
            <div className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-gradient-to-br from-[#12334A] via-[#10243B] to-[#171A35] p-6 shadow-2xl shadow-cyan-950/20 sm:p-7">
              <div className="absolute -right-10 -top-12 h-48 w-48 rounded-full bg-cyan-400/15 blur-3xl" />
              <div className="relative">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-cyan-100">
                    <span className="text-xl">☀</span> Temperature Forecast
                  </div>
                  <span className="rounded-full border border-cyan-200/20 bg-cyan-200/10 px-3 py-1 text-[10px] font-bold text-cyan-200">
                    MODEL 01
                  </span>
                </div>

                <div className="mt-7 flex items-end gap-2">
                  <span className="text-6xl font-black tracking-tighter text-white sm:text-7xl">
                    {predictions.temperature ? predictions.temperature.value.toFixed(2) : '—'}
                  </span>
                  <span className="mb-2 text-2xl font-semibold text-cyan-200">°C</span>
                </div>

                <p className="mt-2 text-xs text-cyan-100/60">
                  {predictions.temperature
                    ? `Last result: ${predictions.temperature.time}`
                    : 'Your trained model output will appear here'}
                </p>

                <div className="mt-7 rounded-2xl border border-white/10 bg-black/15 p-4">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-cyan-100/70">
                    Forecast target
                  </label>
                  <input
                    type="datetime-local"
                    value={temperatureTarget}
                    onChange={e => setTemperatureTarget(e.target.value)}
                    className="mt-2 w-full rounded-xl border border-white/10 bg-[#0B1B2D] p-3 text-sm text-white outline-none focus:border-cyan-300"
                  />
                </div>

                <button
                  onClick={() => runForecast('temperature')}
                  disabled={loading.temperature || !temperatureTarget}
                  className="mt-4 w-full rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3.5 text-sm font-extrabold text-[#061323] shadow-lg shadow-cyan-900/30 transition hover:brightness-110 disabled:cursor-wait disabled:opacity-50"
                >
                  {loading.temperature ? '◌ Running model...' : '↗  RUN TEMPERATURE FORECAST'}
                </button>
              </div>
            </div>

            {/* AQI */}
            <div className="relative overflow-hidden rounded-3xl border border-purple-300/20 bg-gradient-to-br from-[#30204D] via-[#241B43] to-[#171A35] p-6 shadow-2xl shadow-purple-950/20 sm:p-7">
              <div className="absolute -right-10 -top-12 h-48 w-48 rounded-full bg-purple-400/15 blur-3xl" />
              <div className="relative">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-purple-100">
                    <span className="text-xl">◉</span> Air Quality Index
                  </div>
                  <span className="rounded-full border border-purple-200/20 bg-purple-200/10 px-3 py-1 text-[10px] font-bold text-purple-200">
                    MODEL 02
                  </span>
                </div>

                <div className="mt-7 flex items-end gap-3">
                  <span className="text-6xl font-black tracking-tighter text-white sm:text-7xl">
                    {predictions.aqi ? predictions.aqi.value.toFixed(2) : '—'}
                  </span>
                  {aqiStatus && (
                    <span className={`mb-2 rounded-full px-3 py-1 text-xs font-bold ${aqiStatus.bg} ${aqiStatus.color}`}>
                      {aqiStatus.label}
                    </span>
                  )}
                </div>

                <p className="mt-2 text-xs text-purple-100/60">
                  {predictions.aqi
                    ? `Last result: ${predictions.aqi.time}`
                    : 'Your trained model output will appear here'}
                </p>

                <div className="mt-7 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-black/15 p-3">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-purple-100/70">
                      Forecast date
                    </label>
                    <input
                      type="date"
                      value={aqiTarget}
                      onChange={e => setAqiTarget(e.target.value)}
                      className="mt-2 w-full min-w-0 rounded-lg border border-white/10 bg-[#191632] p-2 text-xs text-white outline-none focus:border-purple-300"
                    />
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/15 p-3">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-purple-100/70">
                      Monitoring stations
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={stations}
                      onChange={e => setStations(e.target.value)}
                      className="mt-2 w-full min-w-0 rounded-lg border border-white/10 bg-[#191632] p-2 text-xs text-white outline-none focus:border-purple-300"
                    />
                  </div>
                </div>

                <button
                  onClick={() => runForecast('aqi')}
                  disabled={loading.aqi || !aqiTarget || Number(stations) < 1}
                  className="mt-4 w-full rounded-xl bg-gradient-to-r from-purple-400 to-fuchsia-500 py-3.5 text-sm font-extrabold text-[#160A27] shadow-lg shadow-purple-900/30 transition hover:brightness-110 disabled:cursor-wait disabled:opacity-50"
                >
                  {loading.aqi ? '◌ Running model...' : '↗  RUN AQI FORECAST'}
                </button>
              </div>
            </div>
          </section>

          {/* Errors */}
          {error && (
            <div className="mb-7 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
              <strong>Prediction error:</strong> {error}
            </div>
          )}

          {/* Analytics */}
          <div className="mb-4">
            <h3 className="text-lg font-bold text-white">Model Analytics</h3>
            <p className="mt-1 text-xs text-slate-500">Charts are built from successful predictions in this session</p>
          </div>

          <section className="mb-7 grid gap-5 xl:grid-cols-2">
            <TrendChart
              title="Temperature output trend"
              items={tempHistory}
              unit="°C"
              color="bg-gradient-to-t from-cyan-600 to-cyan-300"
            />
            <TrendChart
              title="AQI output trend"
              items={aqiHistory}
              unit=""
              color="bg-gradient-to-t from-purple-600 to-fuchsia-300"
            />
          </section>

          {/* Model and inputs */}
          <section className="mb-7 grid gap-5 lg:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-[#111A2D]/80 p-5 lg:col-span-2">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-white">Model Intelligence</h3>
                  <p className="mt-1 text-xs text-slate-500">Configured prediction engines</p>
                </div>
                <span className="text-xl text-violet-300">✧</span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-cyan-400/15 bg-cyan-400/5 p-4">
                  <p className="text-xs font-semibold text-cyan-200">TEMPERATURE MODEL</p>
                  <p className="mt-3 text-xl font-black text-white">Random Forest</p>
                  <p className="mt-2 text-xs text-slate-400">Regression · .joblib model</p>
                  <p className="mt-4 text-[11px] text-slate-500">
                    {predictions.temperature ? 'Prediction returned successfully' : 'Waiting for inference'}
                  </p>
                </div>

                <div className="rounded-xl border border-purple-400/15 bg-purple-400/5 p-4">
                  <p className="text-xs font-semibold text-purple-200">AQI MODEL</p>
                  <p className="mt-3 text-xl font-black text-white">Random Forest</p>
                  <p className="mt-2 text-xs text-slate-400">Regression · .joblib model</p>
                  <p className="mt-4 text-[11px] text-slate-500">
                    {predictions.aqi ? 'Prediction returned successfully' : 'Waiting for inference'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#111A2D]/80 p-5">
              <h3 className="font-bold text-white">Input Configuration</h3>
              <p className="mt-1 text-xs text-slate-500">Features sent to your API</p>

              <div className="mt-5 space-y-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Temperature</p>
                  <p className="mt-1 break-all text-xs text-slate-300">timestamp</p>
                </div>
                <div className="h-px bg-white/10" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-purple-300">AQI</p>
                  <p className="mt-1 text-xs text-slate-300">date</p>
                  <p className="mt-1 text-xs text-slate-300">number_of_monitoring_stations</p>
                </div>
                <div className="h-px bg-white/10" />
                <p className="text-[10px] leading-5 text-slate-500">
                  Input fields must match the features and preprocessing used when training your models.
                </p>
              </div>
            </div>
          </section>

          {/* Run history */}
          <section className="mb-8 rounded-2xl border border-white/10 bg-[#111A2D]/80 p-5">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white">Inference Activity</h3>
                <p className="mt-1 text-xs text-slate-500">Recent successful model responses</p>
              </div>
              <span className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-slate-400">
                {history.length} records
              </span>
            </div>

            {history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center">
                <div className="text-3xl text-slate-600">◷</div>
                <p className="mt-3 text-sm font-semibold text-slate-300">No inference records yet</p>
                <p className="mt-1 text-xs text-slate-500">Run either forecast model to populate this activity feed.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {history.map(item => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.035] px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm ${
                        item.model === 'temperature' ? 'bg-cyan-400/10 text-cyan-300' : 'bg-purple-400/10 text-purple-300'
                      }`}>
                        {item.model === 'temperature' ? '☀' : '◉'}
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {item.model === 'temperature' ? 'Temperature forecast' : 'AQI forecast'}
                        </p>
                        <p className="mt-1 text-[10px] text-slate-500">{item.time}</p>
                      </div>
                    </div>
                    <p className="text-lg font-bold text-white">
                      {item.value.toFixed(2)} <span className="text-xs font-medium text-slate-400">{item.model === 'temperature' ? '°C' : 'AQI'}</span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <footer className="border-t border-white/10 py-5 text-center text-[11px] text-slate-600">
            ROHITH STATION · ENVIRONMENTAL INTELLIGENCE PLATFORM · MADURAI
          </footer>
        </main>
      </div>
    </div>
  );
}
