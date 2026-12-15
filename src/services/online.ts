import type { Food } from '../core/types';
import { fromOpenFoodFacts } from '../core/foods';
import type { WeatherNow } from '../core/context';

/**
 * Serviços online OPCIONAIS (desativados por padrão; ativação em Perfil > Privacidade):
 *  - Open Food Facts (ODbL): busca por código de barras/nome. Envia apenas o código ou termo.
 *  - Open-Meteo (CC BY 4.0, sem chave): clima para a corrida. Envia coordenadas arredondadas (~1 km).
 * Nenhum dado de saúde é enviado.
 */

const OFF = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_pt,brands,nutriments,serving_quantity,serving_size';

async function getJSON(url: string, timeoutMs = 8000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('Tempo esgotado. Verifique a conexão.');
    throw new Error(navigator.onLine ? 'Serviço indisponível no momento.' : 'Sem conexão com a internet.');
  } finally {
    clearTimeout(t);
  }
}

export async function offByBarcode(code: string): Promise<Food | null> {
  const j = await getJSON(`${OFF}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`);
  if (j?.status !== 1 || !j.product) return null;
  return fromOpenFoodFacts(code, j.product);
}

export async function offSearch(term: string): Promise<Food[]> {
  const q = new URLSearchParams({ search_terms: term, search_simple: '1', action: 'process', json: '1', page_size: '15', fields: FIELDS, lc: 'pt', cc: 'br' });
  const j = await getJSON(`${OFF}/cgi/search.pl?${q}`);
  return (j?.products ?? []).map((p: any) => (p.code ? fromOpenFoodFacts(p.code, p) : null)).filter(Boolean) as Food[];
}

const WMO: Record<number, string> = {
  0: 'Céu limpo', 1: 'Predomínio de sol', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Neblina', 48: 'Neblina com geada',
  51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte', 61: 'Chuva fraca', 63: 'Chuva', 65: 'Chuva forte', 80: 'Pancadas fracas',
  81: 'Pancadas de chuva', 82: 'Pancadas fortes', 95: 'Trovoadas', 96: 'Trovoadas com granizo', 99: 'Trovoadas fortes',
};

export function getPosition(timeout = 10000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Localização indisponível neste aparelho.'));
    navigator.geolocation.getCurrentPosition(resolve, (e) => reject(new Error(e.code === 1 ? 'Permissão de localização negada.' : 'Não foi possível obter a localização.')), { enableHighAccuracy: false, timeout, maximumAge: 30 * 60_000 });
  });
}

export async function fetchWeather(lat: number, lon: number): Promise<WeatherNow> {
  const la = lat.toFixed(2);
  const lo = lon.toFixed(2);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=precipitation_probability,uv_index&forecast_hours=3&timezone=auto`;
  const j = await getJSON(url);
  const c = j.current;
  return {
    temperatureC: c.temperature_2m,
    apparentC: c.apparent_temperature,
    windKmh: c.wind_speed_10m,
    precipitationProb: j.hourly?.precipitation_probability?.[0] ?? null,
    uv: j.hourly?.uv_index?.[0] ?? null,
    description: WMO[c.weather_code] ?? 'Condição desconhecida',
    fetchedAt: Date.now(),
    source: 'Open-Meteo (CC BY 4.0)',
  };
}
