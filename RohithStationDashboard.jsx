
import React, { useState } from 'react';

export default function RohithStationDashboard() {
  const [loading, setLoading] = useState(false);
  const [predictions, setPredictions] = useState({
    temperature: { value: 28.74, time: '2025-02-11 16:00:00', unit: '°C' },
    aqi: { value: 51.85, time: '2025-05-01 00:00:00', unit: '' }
  });

  const getAQIStatus = (val) => {
    if (val <= 50) return { label: 'Good', color: 'bg-emerald-100 text-emerald-800' };
    if (val <= 100) return { label: 'Moderate', color: 'bg-amber-100 text-amber-800' };
    return { label: 'Unhealthy', color: 'bg-rose-100 text-rose-800' };
  };

  const triggerPrediction = async (modelType, payload) => {
    setLoading(true);
    try {
      const response = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelType, features: payload })
      });
      const data = await response.json();
      if (data.prediction !== undefined) {
        setPredictions(prev => ({
          ...prev,
          [modelType]: {
            value: data.prediction,
            time: new Date().toLocaleString(),
            unit: data.unit === 'degree C' ? '°C' : ''
          }
        }));
      }
    } catch (err) {
      console.error('Failed to trigger live forecast prediction:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-8 text-[#1D1D1F] font-sans">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <header className="mb-10 text-center md:text-left">
          <h1 className="text-3xl font-bold tracking-tight">Rohith Station</h1>
          <p className="text-slate-500 mt-1">Intelligent Air Quality & Temperature Forecasting System</p>
        </header>

        {/* Grid */}
        <div className="grid md:grid-cols-2 gap-6">
          {/* Temperature card */}
          <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm transition-all hover:shadow-md">
            <div className="flex justify-between items-start">
              <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">Live Temperature Forecast</span>
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
            </div>
            <div className="my-6">
              <span className="text-6xl font-bold text-slate-900">{predictions.temperature.value}</span>
              <span className="text-2xl font-semibold text-slate-500 ml-1">{predictions.temperature.unit}</span>
            </div>
            <div className="text-xs text-slate-400 italic mb-6">Target: {predictions.temperature.time}</div>
            <button 
              onClick={() => triggerPrediction('temperature', { timestamp: new Date().toISOString() })}
              disabled={loading}
              className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-2xl transition-all text-sm disabled:opacity-50"
            >
              {loading ? 'Running Inference...' : 'Forecast Next Hour'}
            </button>
          </div>

          {/* AQI card */}
          <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm transition-all hover:shadow-md">
            <div className="flex justify-between items-start">
              <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">Air Quality Index (AQI)</span>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${getAQIStatus(predictions.aqi.value).color}`}>
                {getAQIStatus(predictions.aqi.value).label}
              </span>
            </div>
            <div className="my-6">
              <span className="text-6xl font-bold text-slate-900">{predictions.aqi.value}</span>
            </div>
            <div className="text-xs text-slate-400 italic mb-6">Target: {predictions.aqi.time}</div>
            <button 
              onClick={() => triggerPrediction('aqi', { date: new Date().toISOString(), number_of_monitoring_stations: 1.0 })}
              disabled={loading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-2xl transition-all text-sm disabled:opacity-50"
            >
              {loading ? 'Running Inference...' : 'Forecast Next Day'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
