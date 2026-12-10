import { Prefs } from './storage.js';
import { toast } from './toast.js';
import { safeInject } from './utils.js';
import { el } from './ui-shared.js';
const CACHE_KEY = 'acrylic:weatherCacheV3';
const CITIES_KEY = 'acrylic:savedWeatherCities';
const CACHE_TTL_MS = 20 * 60 * 1000;
const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEATHER_SVGS = {
  clear: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4.8"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2.2v2.4M12 19.4v2.4M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M2.2 12h2.4M19.4 12h2.4M4.9 19.1l1.7-1.7M17.4 6.6l1.7-1.7"/></svg>`,
  partly: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="15.2" cy="8.6" r="3.2" fill="currentColor"/><path stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M15.2 2.6v1.6M21.2 8.6h-1.6M19.4 4.4l-1.1 1.1M11 4.4l1.1 1.1"/><path d="M7.5 19.2h9.2a3.6 3.6 0 0 0 .5-7.16 4.8 4.8 0 0 0-9.28-1.18A3.8 3.8 0 0 0 7.5 19.2Z" fill="currentColor"/></svg>`,
  cloud: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.8 19h10.4a4.2 4.2 0 0 0 .6-8.35 5.6 5.6 0 0 0-10.8-1.4A4.4 4.4 0 0 0 6.8 19Z"/></svg>`,
  rain: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.8 15.8h10.4a3.8 3.8 0 0 0 .5-7.55 5.2 5.2 0 0 0-10.05-1.3A4 4 0 0 0 6.8 15.8Z" fill="currentColor"/><path stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M8.5 18.5l-1 2.4M12.5 18.5l-1 2.4M16.5 18.5l-1 2.4"/></svg>`,
  snow: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.8 15.8h10.4a3.8 3.8 0 0 0 .5-7.55 5.2 5.2 0 0 0-10.05-1.3A4 4 0 0 0 6.8 15.8Z" fill="currentColor"/><circle cx="8.5" cy="19.5" r="1.2" fill="currentColor"/><circle cx="12.5" cy="20.2" r="1.2" fill="currentColor"/><circle cx="16.5" cy="19.5" r="1.2" fill="currentColor"/></svg>`,
  storm: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.8 15.4h10.4a3.8 3.8 0 0 0 .5-7.55 5.2 5.2 0 0 0-10.05-1.3A4 4 0 0 0 6.8 15.4Z" fill="currentColor"/><path d="M13 15.6l-2.6 4h2.2l-1 3.4 4-5h-2.3l1.2-2.4z" fill="currentColor"/></svg>`,
  fog: `<svg class="weather-mono-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7.2 14.5h9.6a3.4 3.4 0 0 0 .45-6.77 4.7 4.7 0 0 0-9.1-1.15A3.6 3.6 0 0 0 7.2 14.5Z" fill="currentColor"/><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M5 17.6h14M7 20.6h10"/></svg>`,
};
function getMonoWeatherSvg(code) {
  const c = Number(code);
  if (c === 0) return WEATHER_SVGS.clear;
  if (c <= 2) return WEATHER_SVGS.partly;
  if (c === 3) return WEATHER_SVGS.cloud;
  if (c === 45 || c === 48) return WEATHER_SVGS.fog;
  if ((c >= 71 && c <= 77) || (c >= 85 && c <= 86)) return WEATHER_SVGS.snow;
  if (c >= 95) return WEATHER_SVGS.storm;
  if (c >= 51) return WEATHER_SVGS.rain;
  return WEATHER_SVGS.partly;
}
const HOURLY_TABS = [
  { id: 'overview', label: '概览' },
  { id: 'precip',   label: '降水' },
  { id: 'wind',     label: '风速' },
  { id: 'humidity', label: '湿度' },
  { id: 'uv',       label: '紫外线' },
  { id: 'pressure', label: '气压' },
];
let pillEl = null;
let dividerEl = null;
let backdropEl = null;
let shellEl = null;
let cityDrawerEl = null;
let escHandler = null;
let currentWeather = null;
let savedCities = [];
let currentUnit = 'c';
let isEnabled = true;
let selectedDayIndex = 1; // 0 = 昨天, 1 = 今天, 2..7 = 未来6天
let activeHourlyTab = 'overview';
let hourlyViewMode = 'chart'; // 'chart' | 'list'
let showFeelsOverlay = true;
function decodeWeatherCode(code, isDay = 1) {
  const c = Number(code);
  const night = isDay === 0;
  if (c === 0) return { icon: night ? '🌙' : '☀️', label: night ? '晴夜' : '晴', theme: night ? 'theme-night' : 'theme-clear' };
  if (c <= 2) return { icon: night ? '☁️' : '⛅', label: '多云', theme: night ? 'theme-night' : 'theme-cloud' };
  if (c === 3) return { icon: '☁️', label: '阴', theme: 'theme-overcast' };
  if (c === 45 || c === 48) return { icon: '🌫️', label: '雾', theme: 'theme-fog' };
  if (c >= 51 && c <= 57) return { icon: '🌦️', label: '毛毛雨', theme: 'theme-rain' };
  if ((c >= 61 && c <= 65) || (c >= 80 && c <= 82)) return { icon: '🌧️', label: '阵雨', theme: 'theme-rain' };
  if (c === 66 || c === 67) return { icon: '🌨️', label: '冻雨', theme: 'theme-snow' };
  if ((c >= 71 && c <= 77) || (c >= 85 && c <= 86)) return { icon: '❄️', label: '降雪', theme: 'theme-snow' };
  if (c >= 95) return { icon: '⛈️', label: '雷阵雨', theme: 'theme-storm' };
  return { icon: '🌤️', label: '晴间多云', theme: night ? 'theme-night' : 'theme-clear' };
}
function windDirectionText(deg) {
  const dirs = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
  const idx = Math.round(((Number(deg) || 0) % 360) / 45) % 8;
  return dirs[idx];
}
function windScaleInfo(kmh) {
  const v = Number(kmh) || 0;
  if (v < 1)  return { level: 0, label: '0级', desc: '无风' };
  if (v < 6)  return { level: 1, label: '1级', desc: '软风' };
  if (v < 12) return { level: 2, label: '2级', desc: '轻风' };
  if (v < 20) return { level: 3, label: '3级', desc: '微风' };
  if (v < 29) return { level: 4, label: '4级', desc: '和风' };
  if (v < 39) return { level: 5, label: '5级', desc: '清风' };
  if (v < 50) return { level: 6, label: '6级', desc: '强风' };
  return { level: 7, label: '7级+', desc: '疾风' };
}
function aqiInfo(aqi) {
  const v = Number(aqi);
  if (!Number.isFinite(v)) return { label: '良', short: '良', color: '#4ade80', advice: '空气清新，适合户外活动' };
  if (v <= 50)  return { label: '优', short: '优', color: '#22c55e', advice: '空气质量令人满意，基本无污染' };
  if (v <= 100) return { label: '良', short: '良', color: '#eab308', advice: '空气质量可接受，敏感人群适当防护' };
  if (v <= 150) return { label: '轻度', short: '轻', color: '#f97316', advice: '易感人群症状轻度加剧，减少户外活动' };
  if (v <= 200) return { label: '中度', short: '中', color: '#ef4444', advice: '建议减少长时间高强度户外锻炼' };
  return { label: '重度', short: '重', color: '#a855f7', advice: '尽量留在室内并开启空气净化' };
}
function uvInfo(uv) {
  const v = Number(uv) || 0;
  if (v < 3)  return { label: '低', color: '#22c55e', advice: '无需特别防护，可安心出行' };
  if (v < 6)  return { label: '中等', color: '#eab308', advice: '外出建议涂抹防晒霜或佩戴墨镜' };
  if (v < 8)  return { label: '强', color: '#f97316', advice: '中午前后注意遮阳防晒' };
  if (v < 11) return { label: '很强', color: '#ef4444', advice: '避免烈日直晒，做好全面防晒' };
  return { label: '极强', color: '#a855f7', advice: '尽量避免正午户外活动' };
}
function visibilityInfo(km) {
  const v = Number(km) || 0;
  if (v >= 20) return { label: '极好', bars: 5, color: '#34d399' };
  if (v >= 10) return { label: '良好', bars: 4, color: '#38bdf8' };
  if (v >= 5)  return { label: '一般', bars: 3, color: '#fbbf24' };
  if (v >= 2)  return { label: '较差', bars: 2, color: '#f97316' };
  return { label: '很差', bars: 1, color: '#ef4444' };
}
function getMoonPhase(date = new Date()) {
  const synodic = 29.53058867;
  const knownNew = Date.UTC(2000, 0, 6, 18, 14, 0);
  const days = (date.getTime() - knownNew) / 86400000;
  const phase = ((days % synodic) + synodic) % synodic;
  const ratio = phase / synodic;
  if (ratio < 0.03 || ratio >= 0.97) return { name: '新月', icon: '🌑', ratio };
  if (ratio < 0.22) return { name: '娥眉月', icon: '🌒', ratio };
  if (ratio < 0.28) return { name: '上弦月', icon: '🌓', ratio };
  if (ratio < 0.47) return { name: '盈凸月', icon: '🌔', ratio };
  if (ratio < 0.53) return { name: '满月', icon: '🌕', ratio };
  if (ratio < 0.72) return { name: '亏凸月', icon: '🌖', ratio };
  if (ratio < 0.78) return { name: '下弦月', icon: '🌗', ratio };
  return { name: '残月', icon: '🌘', ratio };
}
function formatTemp(celsius, unit = currentUnit, withUnit = true) {
  if (!Number.isFinite(celsius)) return '--';
  const val = unit === 'f' ? Math.round(celsius * 9 / 5 + 32) : Math.round(celsius);
  return withUnit ? `${val}°${unit === 'f' ? 'F' : 'C'}` : `${val}°`;
}
function tempNum(celsius, unit = currentUnit) {
  if (!Number.isFinite(celsius)) return 0;
  return unit === 'f' ? Math.round(celsius * 9 / 5 + 32) : Math.round(celsius);
}
function loadSavedCities() {
  try {
    const raw = localStorage.getItem(CITIES_KEY);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function persistSavedCities() {
  try {
    localStorage.setItem(CITIES_KEY, JSON.stringify(savedCities.slice(0, 8)));
  } catch {
  }
}
function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.fetchedAt || Date.now() - parsed.fetchedAt > CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.hourlyAll) || !Array.isArray(parsed.daily)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...data, fetchedAt: Date.now() }));
  } catch {
  }
}
async function fetchFullWeather(lat, lon, cityLabel) {
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,surface_pressure,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,is_day` +
    `&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,relative_humidity_2m,wind_speed_10m,uv_index,visibility,dew_point_2m,surface_pressure,weather_code` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max` +
    `&past_days=1&forecast_days=7&timezone=auto`;
  const aqUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality` +
    `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&current=us_aqi,pm2_5,pm10&timezone=auto`;
  const [forecastRes, aqRes] = await Promise.all([
    fetch(forecastUrl),
    fetch(aqUrl).catch(() => null),
  ]);
  if (!forecastRes.ok) throw new Error('天气服务暂时不可用');
  const json = await forecastRes.json();
  const cur = json?.current;
  if (!cur) throw new Error('天气数据格式异常');
  let aqi = null;
  let pm25 = null;
  let pm10 = null;
  if (aqRes && aqRes.ok) {
    try {
      const aqJson = await aqRes.json();
      aqi = aqJson?.current?.us_aqi ?? null;
      pm25 = aqJson?.current?.pm2_5 ?? null;
      pm10 = aqJson?.current?.pm10 ?? null;
    } catch {
    }
  }
  const h = json?.hourly || {};
  const hourlyAll = (h.time || []).map((t, i) => ({
    iso: String(t),
    dateStr: String(t).slice(0, 10),
    time: String(t).slice(11, 16),
    tempC: h.temperature_2m?.[i],
    feelsC: h.apparent_temperature?.[i],
    precipProb: h.precipitation_probability?.[i] ?? 0,
    precipMm: h.precipitation?.[i] ?? 0,
    humidity: h.relative_humidity_2m?.[i] ?? 0,
    windKmh: h.wind_speed_10m?.[i] ?? 0,
    uv: h.uv_index?.[i] ?? 0,
    visibilityKm: Number.isFinite(h.visibility?.[i]) ? h.visibility[i] / 1000 : 20,
    dewPointC: h.dew_point_2m?.[i],
    pressure: h.surface_pressure?.[i] ?? 1013,
    code: h.weather_code?.[i] ?? 0,
  }));
  const d = json?.daily || {};
  const daily = (d.time || []).slice(0, 8).map((dateStr, i) => {
    const dt = new Date(`${dateStr}T12:00:00`);
    let dayName = WEEKDAYS_ZH[dt.getDay()];
    if (i === 0) dayName = '昨天';
    else if (i === 1) dayName = '今天';
    else if (i === 2) dayName = '明天';
    return {
      dateStr,
      dayNum: dt.getDate(),
      monthDay: `${dt.getMonth() + 1}/${dt.getDate()}`,
      dayName,
      isYesterday: i === 0,
      isToday: i === 1,
      minC: d.temperature_2m_min?.[i],
      maxC: d.temperature_2m_max?.[i],
      code: d.weather_code?.[i] ?? 0,
      sunrise: String(d.sunrise?.[i] || '').slice(11, 16) || '06:30',
      sunset: String(d.sunset?.[i] || '').slice(11, 16) || '18:00',
      uvMax: d.uv_index_max?.[i] ?? 0,
      precipProbMax: d.precipitation_probability_max?.[i] ?? 0,
      precipSum: d.precipitation_sum?.[i] ?? 0,
      windMax: d.wind_speed_10m_max?.[i] ?? 0,
    };
  });
  const curHourKey = String(cur.time || '').slice(0, 13);
  const curHourSlot = hourlyAll.find((x) => x.iso.startsWith(curHourKey)) || hourlyAll[24] || hourlyAll[0] || {};
  const todayDaily = daily[1] || daily[0] || {};
  const yesterdayDaily = daily[0] || null;
  const nowDate = new Date();
  const updatedTime = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
  const data = {
    city: cityLabel || '当前位置',
    lat,
    lon,
    updatedTime,
    isDay: cur.is_day ?? 1,
    tempC: cur.temperature_2m,
    feelsC: cur.apparent_temperature,
    humidity: cur.relative_humidity_2m,
    precipitation: cur.precipitation ?? 0,
    pressure: cur.surface_pressure ?? 1013,
    windKmh: cur.wind_speed_10m ?? 0,
    windGustKmh: cur.wind_gusts_10m ?? cur.wind_speed_10m ?? 0,
    windDir: cur.wind_direction_10m ?? 0,
    cloudCover: cur.cloud_cover ?? 0,
    code: cur.weather_code ?? 0,
    visibilityKm: curHourSlot.visibilityKm ?? 20,
    dewPointC: curHourSlot.dewPointC ?? Math.round((cur.temperature_2m || 20) - ((100 - (cur.relative_humidity_2m || 60)) / 5)),
    uvNow: curHourSlot.uv ?? 0,
    aqi,
    pm25,
    pm10,
    todayMinC: todayDaily.minC ?? cur.temperature_2m,
    todayMaxC: todayDaily.maxC ?? cur.temperature_2m,
    yesterdayMaxC: yesterdayDaily?.maxC ?? null,
    sunrise: todayDaily.sunrise || '06:30',
    sunset: todayDaily.sunset || '18:00',
    todayPrecipSum: todayDaily.precipSum ?? 0,
    todayUvMax: todayDaily.uvMax ?? 0,
    hourlyAll,
    daily,
  };
  currentWeather = data;
  selectedDayIndex = daily.length > 1 ? 1 : 0;
  writeCache(data);
  const existingIdx = savedCities.findIndex((c) => c.city === data.city);
  const summary = {
    city: data.city,
    lat: data.lat,
    lon: data.lon,
    tempC: data.tempC,
    minC: data.todayMinC,
    maxC: data.todayMaxC,
    code: data.code,
    humidity: data.humidity,
    windKmh: data.windKmh,
  };
  if (existingIdx >= 0) savedCities[existingIdx] = summary;
  else savedCities.unshift(summary);
  persistSavedCities();
  renderPill();
  if (backdropEl) renderWeatherModalContent();
  return data;
}
async function searchCities(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=zh&format=json`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const json = await res.json();
  return (json?.results || []).map((place) => {
    const parts = [place.name];
    if (place.admin1 && place.admin1 !== place.name) parts.push(place.admin1);
    if (place.country) parts.push(place.country);
    return {
      label: place.name,
      fullLabel: parts.join(' · '),
      lat: place.latitude,
      lon: place.longitude,
    };
  });
}
function renderPill() {
  if (!pillEl) return;
  pillEl.hidden = !isEnabled;
  if (dividerEl) dividerEl.hidden = !isEnabled;
  if (!isEnabled) return;
  if (!currentWeather) {
    safeInject(pillEl, `${WEATHER_SVGS.partly}<span class="weather-pill-temp">天气</span>`);
    pillEl.title = '点击打开天气窗口并设置城市';
    return;
  }
  const info = decodeWeatherCode(currentWeather.code, currentWeather.isDay);
  const svg = getMonoWeatherSvg(currentWeather.code);
  safeInject(pillEl, `${svg}<span class="weather-pill-temp">${formatTemp(currentWeather.tempC, currentUnit, false)}</span>`);
  pillEl.title = `${currentWeather.city} · ${info.label}（点击查看详细天气预报）`;
}
function closeWeatherModal() {
  if (!backdropEl) return;
  const el = backdropEl;
  backdropEl = null;
  shellEl = null;
  cityDrawerEl = null;
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
  el.classList.remove('is-open');
  window.setTimeout(() => el.remove(), 220);
}
function buildSummaryCopy(w) {
  const info = decodeWeatherCode(w.code, w.isDay);
  let deltaText = '';
  if (Number.isFinite(w.yesterdayMaxC) && Number.isFinite(w.todayMaxC)) {
    const diff = Math.round(w.todayMaxC - w.yesterdayMaxC);
    if (diff >= 2) deltaText = `，今天比昨天高 ${diff}°`;
    else if (diff <= -2) deltaText = `，今天比昨天低 ${Math.abs(diff)}°`;
    else deltaText = '，今日最高温与昨天接近';
  }
  return `当前${info.label}${deltaText}，最高气温 ${formatTemp(w.todayMaxC, currentUnit, false)}，最低 ${formatTemp(w.todayMinC, currentUnit, false)}。`;
}
function buildProactiveAlert(w) {
  const diff = (Number.isFinite(w.yesterdayMaxC) && Number.isFinite(w.todayMaxC))
    ? Math.round(w.todayMaxC - w.yesterdayMaxC)
    : 0;
  const todayHours = (w.hourlyAll || []).filter((x) => x.dateStr === w.daily?.[1]?.dateStr);
  const maxRainProb = todayHours.reduce((m, x) => Math.max(m, x.precipProb || 0), 0);
  if (w.code >= 95) {
    return { badge: '雷雨提醒', tone: 'warn', text: '当前存在雷阵雨天气，尽量减少户外停留并注意防雷避雨。' };
  }
  if (diff <= -4) {
    return { badge: '降温保暖', tone: 'cool', text: `今日较昨日明显降温 ${Math.abs(diff)}°，外出请注意添衣保暖。` };
  }
  if (maxRainProb >= 55) {
    return { badge: '降水提醒', tone: 'rain', text: `今日降水概率最高达 ${maxRainProb}%，建议随身携带雨具。` };
  }
  if ((w.todayUvMax || 0) >= 7) {
    return { badge: '防晒提醒', tone: 'warm', text: `今日紫外线较强（最高 ${Math.round(w.todayUvMax)}），午间出行请做好防晒。` };
  }
  const afterglowProb = w.cloudCover >= 20 && w.cloudCover <= 72 ? 68 : (w.cloudCover < 20 ? 42 : 25);
  return {
    badge: '晚霞预报',
    tone: 'glow',
    text: `今日日落 ${w.sunset} · 霞光概率 ${afterglowProb}%，傍晚前后适合远眺日落余晖。`,
  };
}
function buildSmoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}
function buildHourlyChartSvg(dayHours, tabId, showFeels, sunrise, sunset) {
  const sample = dayHours.filter((_, idx) => idx % 2 === 0).slice(0, 12);
  if (!sample.length) return '';
  const W = 760;
  const H = 148;
  const padL = 32;
  const padR = 32;
  const padTop = 34;
  const padBot = 28;
  const plotH = H - padTop - padBot;
  const getVal = (item) => {
    if (tabId === 'precip') return item.precipProb ?? 0;
    if (tabId === 'wind') return Math.round(item.windKmh ?? 0);
    if (tabId === 'humidity') return Math.round(item.humidity ?? 0);
    if (tabId === 'uv') return Math.round((item.uv ?? 0) * 10) / 10;
    if (tabId === 'pressure') return Math.round(item.pressure ?? 1013);
    return tempNum(item.tempC);
  };
  const getLabel = (v) => {
    if (tabId === 'precip' || tabId === 'humidity') return `${Math.round(v)}%`;
    if (tabId === 'wind') return `${Math.round(v)}`;
    if (tabId === 'uv') return `${v}`;
    if (tabId === 'pressure') return `${Math.round(v)}`;
    return `${Math.round(v)}°`;
  };
  const vals = sample.map(getVal);
  const feelsVals = tabId === 'overview' && showFeels ? sample.map((s) => tempNum(s.feelsC)) : [];
  const allVals = [...vals, ...feelsVals];
  let minV = Math.min(...allVals);
  let maxV = Math.max(...allVals);
  if (maxV - minV < 3) {
    minV -= 2;
    maxV += 2;
  }
  const stepX = sample.length > 1 ? (W - padL - padR) / (sample.length - 1) : 0;
  const toY = (v) => padTop + plotH - ((v - minV) / (maxV - minV)) * plotH;
  const pts = sample.map((item, i) => ({
    x: padL + i * stepX,
    y: toY(vals[i]),
    val: vals[i],
    item,
  }));
  const linePath = buildSmoothPath(pts);
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(H - padBot).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(H - padBot).toFixed(1)} Z`;
  let feelsPath = '';
  if (feelsVals.length === sample.length) {
    const fPts = feelsVals.map((v, i) => ({ x: padL + i * stepX, y: toY(v) }));
    feelsPath = buildSmoothPath(fPts);
  }
  const strokeMap = {
    overview: '#fbbf24',
    precip: '#38bdf8',
    wind: '#a78bfa',
    humidity: '#22d3ee',
    uv: '#fb923c',
    pressure: '#60a5fa',
  };
  const stroke = strokeMap[tabId] || '#fbbf24';
  const srHour = parseInt((sunrise || '06:30').slice(0, 2), 10);
  const ssHour = parseInt((sunset || '18:00').slice(0, 2), 10);
  const dotsAndLabels = pts.map((p) => {
    const hNum = parseInt(p.item.time.slice(0, 2), 10);
    let astroTag = '';
    if (Math.abs(hNum - srHour) <= 1 && srHour >= hNum && srHour < hNum + 2) {
      astroTag = `<text x="${p.x.toFixed(1)}" y="${H - 2}" text-anchor="middle" fill="#fde68a" font-size="9.5">🌅 ${sunrise}</text>`;
    } else if (Math.abs(hNum - ssHour) <= 1 && ssHour >= hNum && ssHour < hNum + 2) {
      astroTag = `<text x="${p.x.toFixed(1)}" y="${H - 2}" text-anchor="middle" fill="#fdba74" font-size="9.5">🌇 ${sunset}</text>`;
    }
    return `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="${stroke}" stroke="rgba(15,23,42,0.85)" stroke-width="1.5"/>
      <text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" fill="rgba(255,255,255,0.95)" font-size="11.5" font-weight="600">${getLabel(p.val)}</text>
      <text x="${p.x.toFixed(1)}" y="${(H - 13).toFixed(1)}" text-anchor="middle" fill="rgba(255,255,255,0.62)" font-size="10.5">${p.item.time}</text>
      ${astroTag}
    `;
  }).join('');
  return `
    <svg class="msn-hourly-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="每小时趋势图">
      <defs>
        <linearGradient id="msnAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${stroke}" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="${stroke}" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${H - padBot}" x2="${W - padR}" y2="${H - padBot}" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
      <path d="${areaPath}" fill="url(#msnAreaGrad)"/>
      ${feelsPath ? `<path d="${feelsPath}" fill="none" stroke="#fb7185" stroke-width="1.8" stroke-dasharray="4 4" opacity="0.85"/>` : ''}
      <path d="${linePath}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linecap="round"/>
      ${dotsAndLabels}
    </svg>
  `;
}
function buildArcGaugeSvg(ratio, gradId, stops, centerText, subText) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const r = 34;
  const cx = 44;
  const cy = 44;
  const startAngle = Math.PI * 0.78;
  const endAngle = Math.PI * 2.22;
  const sweep = endAngle - startAngle;
  const angle = startAngle + sweep * clamped;
  const dx = cx + r * Math.cos(angle);
  const dy = cy + r * Math.sin(angle);
  const sx = cx + r * Math.cos(startAngle);
  const sy = cy + r * Math.sin(startAngle);
  const ex = cx + r * Math.cos(endAngle);
  const ey = cy + r * Math.sin(endAngle);
  return `
    <svg class="msn-gauge-svg" viewBox="0 0 88 78" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="0%" y1="50%" x2="100%" y2="50%">
          ${stops}
        </linearGradient>
      </defs>
      <path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 1 1 ${ex.toFixed(1)} ${ey.toFixed(1)}"
        fill="none" stroke="url(#${gradId})" stroke-width="6.5" stroke-linecap="round"/>
      <circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="4.6" fill="#ffffff" stroke="rgba(15,23,42,0.85)" stroke-width="2"/>
      <text x="${cx}" y="${cy + 3}" text-anchor="middle" fill="#ffffff" font-size="16" font-weight="700">${centerText}</text>
      <text x="${cx}" y="${cy + 18}" text-anchor="middle" fill="rgba(255,255,255,0.68)" font-size="9.5">${subText}</text>
    </svg>
  `;
}
function buildWindCompassSvg(deg, levelText) {
  const rot = Number(deg) || 0;
  return `
    <svg class="msn-compass-svg" viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r="32" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.2)" stroke-width="1.5" stroke-dasharray="2 3"/>
      <text x="42" y="16" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-size="9" font-weight="600">北</text>
      <text x="70" y="45" text-anchor="middle" fill="rgba(255,255,255,0.52)" font-size="9">东</text>
      <text x="42" y="74" text-anchor="middle" fill="rgba(255,255,255,0.52)" font-size="9">南</text>
      <text x="14" y="45" text-anchor="middle" fill="rgba(255,255,255,0.52)" font-size="9">西</text>
      <g transform="rotate(${rot} 42 42)">
        <line x1="42" y1="62" x2="42" y2="24" stroke="#34d399" stroke-width="2" stroke-linecap="round"/>
        <polygon points="42,19 37.5,27 46.5,27" fill="#34d399"/>
      </g>
      <circle cx="42" cy="42" r="12" fill="rgba(15,23,42,0.82)" stroke="rgba(255,255,255,0.18)" stroke-width="1"/>
      <text x="42" y="45.5" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="700">${levelText}</text>
    </svg>
  `;
}
function buildSunArcSvg(sunrise, sunset) {
  const toMin = (str) => {
    const [hh, mm] = String(str || '06:00').split(':').map(Number);
    return (hh || 0) * 60 + (mm || 0);
  };
  const sr = toMin(sunrise);
  const ss = toMin(sunset);
  const now = new Date();
  const curM = now.getHours() * 60 + now.getMinutes();
  const progress = ss > sr ? Math.max(0, Math.min(1, (curM - sr) / (ss - sr))) : 0.5;
  const sunX = 12 + progress * 96;
  const sunY = 48 - Math.sin(progress * Math.PI) * 32;
  return `
    <svg class="msn-sun-svg" viewBox="0 0 120 62" aria-hidden="true">
      <defs>
        <linearGradient id="sunArcGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#fb923c"/>
          <stop offset="50%" stop-color="#fde047"/>
          <stop offset="100%" stop-color="#f472b6"/>
        </linearGradient>
      </defs>
      <line x1="6" y1="48" x2="114" y2="48" stroke="rgba(255,255,255,0.22)" stroke-width="1" stroke-dasharray="3 3"/>
      <path d="M 12 48 Q 60 -16 108 48" fill="none" stroke="url(#sunArcGrad)" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="5.5" fill="#fde047" stroke="#ffffff" stroke-width="1.8"/>
    </svg>
  `;
}
function buildPressureSparkSvg(hours) {
  const ptsData = (hours || []).filter((_, i) => i % 3 === 0).slice(0, 8).map((x) => x.pressure ?? 1013);
  if (ptsData.length < 2) return '';
  const minP = Math.min(...ptsData) - 1;
  const maxP = Math.max(...ptsData) + 1;
  const pts = ptsData.map((v, i) => ({
    x: 6 + (i / (ptsData.length - 1)) * 96,
    y: 38 - ((v - minP) / Math.max(1, maxP - minP)) * 28,
  }));
  const d = buildSmoothPath(pts);
  const last = pts[pts.length - 1];
  return `
    <svg class="msn-spark-svg" viewBox="0 0 108 46" aria-hidden="true">
      <path d="${d}" fill="none" stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="3.5" fill="#93c5fd" stroke="#fff" stroke-width="1.4"/>
    </svg>
  `;
}
function renderCityDrawer() {
  if (!cityDrawerEl) return;
  cityDrawerEl.textContent = '';
  const input = el('input', { type: 'text', class: 'rb-field-input', placeholder: '搜索城市（如 广州、北京、上海、Tokyo）', autocomplete: 'off' });
  const geoBtn = el('button', {
    type: 'button', class: 'weather-action-btn', text: '📍', title: '使用当前位置定位',
    onClick: () => {
      if (!navigator.geolocation) { toast.error('当前浏览器不支持定位'); return; }
      geoBtn.disabled = true;
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            await Prefs.set('weatherCity', '当前位置');
            await fetchFullWeather(pos.coords.latitude, pos.coords.longitude, '当前位置');
            cityDrawerEl?.classList.remove('is-open');
            toast.success('已定位并更新天气');
          } catch { toast.error('获取定位天气失败'); }
          finally { geoBtn.disabled = false; }
        },
        () => { geoBtn.disabled = false; toast.error('定位权限被拒绝，请手动搜索城市'); },
        { timeout: 8000 }
      );
    },
  });
  const resultsBox = el('div', { class: 'rb-city-results' });
  let searchTimer = 0;
  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = input.value.trim();
    if (!q) { resultsBox.textContent = ''; return; }
    searchTimer = window.setTimeout(async () => {
      const list = await searchCities(q);
      resultsBox.textContent = '';
      if (!list.length) { resultsBox.appendChild(el('div', { style: 'font-size:0.76rem;color:var(--text-muted);', text: '未找到匹配城市' })); return; }
      list.forEach((place) => {
        const btn = el('button', {
          type: 'button', class: 'rb-city-result-btn', text: place.fullLabel,
          onClick: async () => {
            btn.disabled = true;
            try {
              await Prefs.set('weatherCity', place.label);
              await fetchFullWeather(place.lat, place.lon, place.label);
              input.value = ''; resultsBox.textContent = '';
              cityDrawerEl?.classList.remove('is-open');
              toast.success(`已切换至 ${place.label}`);
            } catch { toast.error('加载城市天气失败'); }
          },
        });
        resultsBox.appendChild(btn);
      });
    }, 280);
  });
  const savedList = el('div', { class: 'rb-saved-cities-list' },
    savedCities.map((item) => {
      const isActive = currentWeather?.city === item.city;
      const info = decodeWeatherCode(item.code);
      return el('div', {
        class: `rb-saved-city-card${isActive ? ' is-active' : ''}`,
        onClick: async () => {
          try { await Prefs.set('weatherCity', item.city); await fetchFullWeather(item.lat, item.lon, item.city); cityDrawerEl?.classList.remove('is-open'); }
          catch { toast.error('切换城市失败'); }
        },
      },
        el('div', null,
          el('div', { style: 'font-weight:600;font-size:0.9rem;', text: `${isActive ? '📌 ' : ''}${item.city} · ${info.icon} ${info.label}` }),
          el('div', { style: 'font-size:0.74rem;color:var(--text-secondary);margin-top:3px;', text: `${formatTemp(item.minC, currentUnit, false)} ~ ${formatTemp(item.maxC)} · 湿度 ${Math.round(item.humidity ?? 0)}%` })
        ),
        savedCities.length > 1 ? el('button', {
          type: 'button', class: 'rb-saved-city-del', text: '×', title: '移除城市',
          onClick: (e) => {
            e.stopPropagation();
            savedCities = savedCities.filter((c) => c.city !== item.city);
            persistSavedCities(); renderCityDrawer();
            if (backdropEl) renderWeatherModalContent();
          },
        }) : null
      );
    })
  );
  cityDrawerEl.append(
    el('div', { class: 'rb-drawer-head' }, el('h3', { class: 'rb-drawer-title', text: '城市管理' }), el('button', { type: 'button', class: 'rb-drawer-close', text: '✕', onClick: () => cityDrawerEl?.classList.remove('is-open') })),
    el('div', { class: 'rb-city-search-row' }, input, geoBtn),
    resultsBox,
    savedList
  );
}
function renderWeatherModalContent() {
  if (!backdropEl) return;
  const main = backdropEl.querySelector('.rb-weather-main');
  if (!main) return;
  main.textContent = '';
  if (!currentWeather) {
    main.appendChild(el('div', { style: 'margin:auto;text-align:center;' },
      el('p', { style: 'font-size:1rem;margin-bottom:14px;', text: '尚未设置天气城市，请先搜索城市或点击定位。' }),
      el('button', { type: 'button', class: 'rb-primary-btn', text: '搜索 / 定位城市', onClick: () => { renderCityDrawer(); cityDrawerEl?.classList.add('is-open'); } })
    ));
    return;
  }
  const w = currentWeather;
  const info = decodeWeatherCode(w.code, w.isDay);
  const aq = aqiInfo(w.aqi);
  const uv = uvInfo(w.uvNow);
  const wind = windScaleInfo(w.windKmh);
  const vis = visibilityInfo(w.visibilityKm);
  const moon = getMoonPhase();
  if (shellEl) shellEl.className = `rb-modal-shell rb-weather-shell sky-${info.theme}`;
  const citiesToShow = savedCities.length ? savedCities : [{ city: w.city, tempC: w.tempC, code: w.code, lat: w.lat, lon: w.lon }];
  const refreshBtn = el('button', {
    type: 'button', class: 'weather-unit-btn', text: '↻', title: '刷新天气数据',
    onClick: async () => {
      refreshBtn.disabled = true;
      try { await fetchFullWeather(w.lat, w.lon, w.city); toast.success('天气已更新'); }
      catch { toast.error('刷新失败'); }
      finally { refreshBtn.disabled = false; }
    },
  });
  const topBar = el('div', { class: 'msn-top-bar' },
    el('div', { class: 'msn-city-pills' },
      ...citiesToShow.slice(0, 5).map((c) => {
        const cInfo = decodeWeatherCode(c.code);
        return el('button', {
          type: 'button',
          class: `msn-city-pill${c.city === w.city ? ' is-active' : ''}`,
          text: `${c.city} ${cInfo.icon} ${formatTemp(c.tempC, currentUnit, false)}`,
          onClick: async () => {
            if (c.city === w.city) return;
            try { await Prefs.set('weatherCity', c.city); await fetchFullWeather(c.lat, c.lon, c.city); }
            catch { toast.error('切换城市失败'); }
          },
        });
      }),
      el('button', {
        type: 'button', class: 'msn-city-pill msn-city-add-pill', text: '📍 城市管理',
        onClick: (e) => { e.stopPropagation(); renderCityDrawer(); cityDrawerEl?.classList.add('is-open'); },
      })
    ),
    el('div', { class: 'msn-top-actions' },
      refreshBtn,
      el('button', {
        type: 'button', class: 'weather-unit-btn', text: currentUnit === 'c' ? '°C' : '°F', title: '切换摄氏度 / 华氏度',
        onClick: async () => { currentUnit = currentUnit === 'c' ? 'f' : 'c'; await Prefs.set('weatherUnit', currentUnit); renderPill(); renderWeatherModalContent(); },
      })
    )
  );
  const aqiChip = el('span', { class: 'msn-aqi-badge', text: `空气${aq.label}${Number.isFinite(w.aqi) ? ` · AQI ${Math.round(w.aqi)}` : ''}` });
  aqiChip.style.setProperty('--aqi-color', aq.color);
  const metricItems = [
    { k: '空气质量', v: Number.isFinite(w.aqi) ? `${Math.round(w.aqi)} · ${aq.label}` : aq.label, dot: aq.color },
    { k: '风速风向', v: `${windDirectionText(w.windDir)} ${wind.label}` },
    { k: '相对湿度', v: `${Math.round(w.humidity ?? 0)}%` },
    { k: '体感温度', v: formatTemp(w.feelsC, currentUnit, false) },
    { k: '能见度',   v: `${Math.round(w.visibilityKm)} 公里` },
    { k: '紫外线',   v: `${Math.round(w.uvNow)} · ${uv.label}` },
    { k: '气压',     v: `${Math.round(w.pressure)} hPa` },
    { k: '露点',     v: formatTemp(w.dewPointC, currentUnit, false) },
  ];
  const alertInfo = buildProactiveAlert(w);
  const heroCard = el('section', { class: 'msn-hero-card' },
    el('div', { class: 'msn-hero-head' },
      el('div', { class: 'msn-hero-title-wrap' },
        el('span', { class: 'msn-hero-loc', text: `${w.city} · 当前天气` }),
        el('span', { class: 'msn-hero-time', text: `更新于 ${w.updatedTime || '--:--'}` })
      ),
      aqiChip
    ),
    el('div', { class: 'msn-hero-body' },
      el('div', { class: 'msn-hero-left' },
        el('div', { class: `rb-weather-squircle ${info.theme}` }, el('span', { class: 'rb-weather-squircle-emoji', text: info.icon })),
        el('div', { class: 'msn-hero-temp-group' },
          el('div', { class: 'msn-big-temp', text: formatTemp(w.tempC, currentUnit, false) }),
          el('div', { class: 'msn-cond-line', text: `${info.label} · ${formatTemp(w.todayMinC, currentUnit, false)} / ${formatTemp(w.todayMaxC, currentUnit, false)}` }),
          el('div', { class: 'msn-summary-line', text: buildSummaryCopy(w) })
        )
      ),
      el('div', { class: 'msn-metrics-grid' },
        metricItems.map((m) => el('div', { class: 'msn-metric-cell' },
          el('div', { class: 'msn-metric-k', text: m.k }),
          el('div', { class: 'msn-metric-v' }, m.dot ? el('span', { class: 'msn-metric-dot', style: { background: m.dot } }) : null, m.v)
        ))
      )
    ),
    el('div', { class: `hw-alert-bar tone-${alertInfo.tone}` },
      el('span', { class: 'hw-alert-badge', text: alertInfo.badge }),
      el('span', { class: 'hw-alert-text', text: alertInfo.text })
    )
  );
  const dailyList = w.daily || [];
  if (selectedDayIndex >= dailyList.length) selectedDayIndex = Math.min(1, dailyList.length - 1);
  const dayStrip = el('div', { class: 'msn-day-strip' },
    dailyList.map((day, idx) => {
      const dInfo = decodeWeatherCode(day.code);
      return el('button', {
        type: 'button',
        class: `msn-day-card${day.isYesterday ? ' is-yesterday' : ''}${idx === selectedDayIndex ? ' is-selected' : ''}`,
        onClick: () => { selectedDayIndex = idx; renderWeatherModalContent(); },
      },
        el('div', { class: 'msn-day-head', text: `${day.dayNum} ${day.dayName}` }),
        el('div', { class: 'msn-day-mid' },
          el('span', { class: 'msn-day-icon', text: dInfo.icon }),
          el('div', { class: 'msn-day-temps' },
            el('span', { class: 'msn-day-hi', text: formatTemp(day.maxC, currentUnit, false) }),
            el('span', { class: 'msn-day-lo', text: formatTemp(day.minC, currentUnit, false) })
          )
        ),
        el('div', { class: 'msn-day-foot', text: day.precipProbMax >= 20 ? `💧 ${day.precipProbMax}%` : dInfo.label })
      );
    })
  );
  const selectedDay = dailyList[selectedDayIndex] || dailyList[1] || dailyList[0];
  const dayHours = (w.hourlyAll || []).filter((x) => x.dateStr === selectedDay?.dateStr);
  const hourlyToolbar = el('div', { class: 'msn-hourly-toolbar' },
    el('div', { class: 'msn-hourly-tabs' },
      HOURLY_TABS.map((tab) => el('button', {
        type: 'button',
        class: `msn-tab-pill${activeHourlyTab === tab.id ? ' is-active' : ''}`,
        text: tab.label,
        onClick: () => { activeHourlyTab = tab.id; renderWeatherModalContent(); },
      }))
    ),
    el('div', { class: 'msn-hourly-tools' },
      activeHourlyTab === 'overview' && hourlyViewMode === 'chart'
        ? el('button', { type: 'button', class: `msn-mini-toggle${showFeelsOverlay ? ' is-on' : ''}`, text: '体感曲线', onClick: () => { showFeelsOverlay = !showFeelsOverlay; renderWeatherModalContent(); } })
        : null,
      el('div', { class: 'msn-view-seg' },
        [['chart', '图表'], ['list', '列表']].map(([mode, label]) => el('button', {
          type: 'button',
          class: `msn-view-btn${hourlyViewMode === mode ? ' is-active' : ''}`,
          text: label,
          onClick: () => { hourlyViewMode = mode; renderWeatherModalContent(); },
        }))
      )
    )
  );
  const hourlyBody = el('div', { class: 'msn-hourly-body' });
  if (hourlyViewMode === 'chart') {
    const precipBar = el('div', { class: 'msn-precip-bar' },
      dayHours.filter((_, i) => i % 2 === 0).slice(0, 12).map((slot) => {
        const prob = Math.round(slot.precipProb ?? 0);
        const cell = el('div', { class: 'msn-precip-cell', text: `💧${prob}%` });
        cell.style.setProperty('--rain-alpha', String(Math.min(0.45, prob / 160)));
        return cell;
      })
    );
    hourlyBody.append(
      el('div', { class: 'msn-chart-wrap', html: buildHourlyChartSvg(dayHours, activeHourlyTab, showFeelsOverlay, selectedDay?.sunrise, selectedDay?.sunset) }),
      precipBar,
      el('div', { class: 'msn-chart-legend' },
        el('span', { text: `${selectedDay?.dayName || '今天'} (${selectedDay?.monthDay || ''}) · ${HOURLY_TABS.find((t) => t.id === activeHourlyTab)?.label || '概览'}${activeHourlyTab === 'overview' && showFeelsOverlay ? '（虚线：体感温度）' : ''}` }),
        el('span', { text: `月相：${moon.icon} ${moon.name}` })
      )
    );
  } else {
    const strip = el('div', { class: 'rb-hourly-strip' },
      dayHours.map((h) => {
        const hInfo = decodeWeatherCode(h.code);
        return el('div', { class: 'rb-hourly-card' },
          el('div', { class: 'rb-hourly-icon', text: hInfo.icon }),
          el('div', { class: 'rb-hourly-temp', text: formatTemp(h.tempC, currentUnit, false) }),
          el('div', { class: 'rb-hourly-desc', text: h.precipProb >= 15 ? `💧 ${h.precipProb}%` : hInfo.label }),
          el('div', { class: 'rb-hourly-time', text: h.time })
        );
      })
    );
    strip.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollLeft += e.deltaY; }
    }, { passive: false });
    hourlyBody.appendChild(strip);
  }
  const forecastWrap = el('section', { class: 'msn-forecast-block' }, dayStrip, el('div', { class: 'msn-hourly-panel' }, hourlyToolbar, hourlyBody));
  const makeCard = (titleText, bodyHtml, footText) => el('div', { class: 'msn-detail-card' },
    el('div', { class: 'msn-detail-title', text: titleText }),
    el('div', { class: 'msn-detail-body', html: bodyHtml }),
    el('div', { class: 'msn-detail-foot', text: footText })
  );
  const bento = el('div', { class: 'msn-bento-grid' });
  const aqiVal = Number.isFinite(w.aqi) ? Math.round(w.aqi) : 32;
  const aqiStops = `<stop offset="0%" stop-color="#22c55e"/><stop offset="45%" stop-color="#eab308"/><stop offset="75%" stop-color="#f97316"/><stop offset="100%" stop-color="#ef4444"/>`;
  const uvVal = Math.round((w.uvNow || 0) * 10) / 10;
  const uvStops = `<stop offset="0%" stop-color="#22c55e"/><stop offset="30%" stop-color="#eab308"/><stop offset="60%" stop-color="#f97316"/><stop offset="85%" stop-color="#ef4444"/><stop offset="100%" stop-color="#a855f7"/>`;
  const toMin = (s) => { const [hh, mm] = String(s || '06:00').split(':').map(Number); return (hh || 0) * 60 + (mm || 0); };
  const durMin = Math.max(0, toMin(w.sunset) - toMin(w.sunrise));
  const hum = Math.round(w.humidity ?? 0);
  const activeHumBars = Math.max(1, Math.round((hum / 100) * 7));
  const humBarsHtml = Array.from({ length: 7 }, (_, i) => `<span class="msn-hum-bar${i < activeHumBars ? ' is-filled' : ''}" style="height:${34 + i * 9}%"></span>`).join('');
  const visBarsHtml = [100, 84, 68, 52, 36].map((pct, i) => {
    const lit = (5 - i) <= vis.bars;
    return `<span class="msn-vis-bar${lit ? ' is-lit' : ''}" style="width:${pct}%;${lit ? `background:${vis.color}` : ''}"></span>`;
  }).join('');
  const todayHours = (w.hourlyAll || []).filter((x) => x.dateStr === w.daily?.[1]?.dateStr);
  const pDiff = (todayHours[todayHours.length - 1]?.pressure ?? w.pressure) - (todayHours[0]?.pressure ?? w.pressure);
  const pTrend = pDiff > 1.5 ? '缓慢上升' : (pDiff < -1.5 ? '缓慢下降' : '趋于稳定');
  const feels = w.feelsC ?? w.tempC ?? 20;
  const dress = feels >= 26 ? '短袖清凉' : (feels >= 19 ? '薄长袖' : (feels >= 12 ? '薄外套' : '保暖大衣'));
  const sport = (w.code >= 51 || w.windKmh >= 30) ? '室内运动' : '适宜户外';
  const cold = (Math.abs((w.todayMaxC || 20) - (w.todayMinC || 15)) >= 10 || feels <= 10) ? '较易感冒' : '不易感冒';
  const wash = (w.daily?.[1]?.precipProbMax || 0) >= 40 ? '不宜洗车' : '适宜洗车';
  bento.append(
    makeCard('空气质量指数', `<div class="msn-detail-row">${buildArcGaugeSvg(aqiVal / 200, 'aqiArcGrad', aqiStops, String(aqiVal), aq.label)}<div class="msn-detail-kv"><div><span>PM2.5</span><b>${Number.isFinite(w.pm25) ? `${Math.round(w.pm25)} μg/m³` : '--'}</b></div><div><span>PM10</span><b>${Number.isFinite(w.pm10) ? `${Math.round(w.pm10)} μg/m³` : '--'}</b></div></div></div>`, aq.advice),
    makeCard('紫外线指数', `<div class="msn-detail-row">${buildArcGaugeSvg(uvVal / 11, 'uvArcGrad', uvStops, String(Math.round(uvVal)), uv.label)}<div class="msn-detail-kv"><div><span>今日峰值</span><b>${Math.round(w.todayUvMax || uvVal)}</b></div><div><span>防护等级</span><b>${uv.label}</b></div></div></div>`, uv.advice),
    makeCard('风力风向', `<div class="msn-detail-row">${buildWindCompassSvg(w.windDir, wind.label)}<div class="msn-detail-kv"><div><span>风速</span><b>${Math.round(w.windKmh)} km/h</b></div><div><span>阵风</span><b>${Math.round(w.windGustKmh)} km/h</b></div></div></div>`, `${windDirectionText(w.windDir)} · ${wind.desc} (${Math.round(w.windDir)}°)`),
    makeCard('日出日落', `<div class="msn-sun-wrap">${buildSunArcSvg(w.sunrise, w.sunset)}<div class="msn-sun-times"><span>🌅 ${w.sunrise}</span><span>🌇 ${w.sunset}</span></div></div>`, `日照时长 ${Math.floor(durMin / 60)}小时${durMin % 60}分 · 云量 ${Math.round(w.cloudCover)}%`),
    makeCard('湿度与露点', `<div class="msn-detail-row"><div class="msn-hum-bars">${humBarsHtml}</div><div class="msn-detail-kv"><div><span>湿度</span><b>${hum}%</b></div><div><span>露点</span><b>${formatTemp(w.dewPointC, currentUnit, false)}</b></div></div></div>`, hum > 75 ? '空气偏潮湿' : (hum < 35 ? '空气偏干燥，注意补水' : '湿度舒适宜人')),
    makeCard('能见度', `<div class="msn-detail-row"><div class="msn-vis-bars">${visBarsHtml}</div><div class="msn-detail-kv"><div><span>距离</span><b>${Math.round(w.visibilityKm)} km</b></div><div><span>状态</span><b>${vis.label}</b></div></div></div>`, `视野${vis.label}，24h 降水 ${Number(w.todayPrecipSum || 0).toFixed(1)} mm`),
    makeCard('气压趋势', `<div class="msn-spark-wrap">${buildPressureSparkSvg(todayHours)}<div class="msn-spark-val"><b>${Math.round(w.pressure)}</b><span>hPa</span></div></div>`, `未来变化：${pTrend}`),
    makeCard('生活指数', `<div class="hw-life-grid"><div class="hw-life-item"><span>👕 穿衣</span><b>${dress}</b></div><div class="hw-life-item"><span>🏃 运动</span><b>${sport}</b></div><div class="hw-life-item"><span>🤧 感冒</span><b>${cold}</b></div><div class="hw-life-item"><span>🚗 洗车</span><b>${wash}</b></div></div>`, `月相 ${moon.icon} ${moon.name} · 综合舒适度良好`)
  );
  const detailsSec = el('section', { class: 'msn-details-section' },
    el('div', { class: 'rb-weather-section-head' },
      el('h4', { class: 'rb-weather-section-title', text: `天气详细信息 · ${w.updatedTime || ''}` }),
      el('span', { class: 'rb-weather-scroll-hint', text: '实时气象可视化与生活指数' })
    ),
    bento
  );
  main.append(topBar, heroCard, forecastWrap, detailsSec);
}
export function openWeatherModal() {
  if (backdropEl) return;
  cityDrawerEl = el('aside', { class: 'rb-city-drawer' });
  shellEl = el('div', { class: 'rb-modal-shell rb-weather-shell', role: 'dialog', 'aria-label': '天气预报' },
    el('button', { type: 'button', class: 'rb-modal-close-btn', text: '✕', title: '关闭 (Esc)', onClick: closeWeatherModal }),
    el('main', { class: 'rb-weather-main', onClick: () => cityDrawerEl?.classList.remove('is-open') }),
    cityDrawerEl
  );
  backdropEl = el('div', { class: 'rb-modal-backdrop', onClick: (e) => { if (e.target === backdropEl) closeWeatherModal(); } }, shellEl);
  document.body.appendChild(backdropEl);
  renderWeatherModalContent();
  renderCityDrawer();
  requestAnimationFrame(() => backdropEl?.classList.add('is-open'));
  escHandler = (e) => {
    if (e.key === 'Escape') {
      if (cityDrawerEl?.classList.contains('is-open')) cityDrawerEl.classList.remove('is-open');
      else closeWeatherModal();
    }
  };
  document.addEventListener('keydown', escHandler);
}
export async function initWeather() {
  const host = document.getElementById('clock-meta-row');
  if (!host) return;
  savedCities = loadSavedCities();
  const [showWeather, savedCity, savedUnit] = await Promise.all([
    Prefs.get('showWeather'),
    Prefs.get('weatherCity'),
    Prefs.get('weatherUnit'),
  ]);
  isEnabled = showWeather !== false;
  currentUnit = savedUnit === 'f' ? 'f' : 'c';
  dividerEl = document.createElement('span');
  dividerEl.className = 'clock-meta-divider';
  dividerEl.setAttribute('aria-hidden', 'true');
  pillEl = document.createElement('button');
  pillEl.id = 'weather-pill';
  pillEl.type = 'button';
  pillEl.className = 'weather-pill';
  pillEl.addEventListener('click', (e) => {
    e.stopPropagation();
    openWeatherModal();
  });
  host.append(dividerEl, pillEl);
  const cached = readCache();
  if (cached && (!savedCity || cached.city === savedCity)) {
    currentWeather = cached;
    renderPill();
  } else {
    renderPill();
    if (isEnabled) {
      const targetCity = savedCity || savedCities[0]?.city || '广州';
      const match = savedCities.find((c) => c.city === targetCity);
      if (match) {
        fetchFullWeather(match.lat, match.lon, match.city).catch(() => {});
      } else {
        searchCities(targetCity)
          .then((list) => {
            if (list[0]) return fetchFullWeather(list[0].lat, list[0].lon, list[0].label);
          })
          .catch(() => {});
      }
    }
  }
  Prefs.onChange((changes) => {
    if ('showWeather' in changes) {
      isEnabled = changes.showWeather !== false;
      renderPill();
    }
    if ('weatherUnit' in changes) {
      currentUnit = changes.weatherUnit === 'f' ? 'f' : 'c';
      renderPill();
      if (backdropEl) renderWeatherModalContent();
    }
  });
}
