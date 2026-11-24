const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request(path) {
  if (!API_BASE_URL) {
    throw new Error('VITE_API_BASE_URL is not configured in Vercel.');
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof payload.detail === 'string'
      ? payload.detail
      : payload.detail?.message || payload.error || `API request failed (${response.status})`;
    throw new Error(detail);
  }
  return payload;
}

export const getApiHealth = () => request('/api/health');
export const getCurrentWeather = () => request('/api/weather/current');
export const getCurrentAirQuality = () => request('/api/air-quality/current');
export const getCurrentEnvironmentalData = () => request('/api/data/current');
export const getTemperatureForecast = (forecastFor) => {
  const query = forecastFor ? `?forecast_for=${encodeURIComponent(forecastFor)}` : '';
  return request(`/api/predict/temperature${query}`);
};
export const getAqiMlForecast = () => request('/api/predict/aqi');

export function formatIST(timestamp) {
  if (!timestamp) return 'Not available';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Invalid timestamp';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date);
}
