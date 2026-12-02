import type { Tool, ToolContext } from './types';

/**
 * Everyday lookups that models can't do on their own, using free official APIs with no key or account:
 * Open-Meteo (weather + geocoding) and Frankfurter (European Central Bank exchange rates).
 * date_time needs no network at all.
 */

const timeout = (ctx: ToolContext, ms = 15_000) => AbortSignal.any([ctx.signal, AbortSignal.timeout(ms)]);
const errorResult = (err: unknown) => ({ content: err instanceof Error ? err.message : String(err), isError: true });

// --- date_time ---------------------------------------------------------------------------

/**
 * An IANA timezone from what a model passes: "Europe/Lisbon", or a city in the timezone database
 * ("Tokyo", "new york", "Los Angeles"), matched offline. Throws a readable error otherwise.
 */
export function zone(tz: string | undefined): string | undefined {
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    const city = tz.split(',')[0]!.trim().toLowerCase().replace(/\s+/g, '_');
    const hit = Intl.supportedValuesOf('timeZone').find((z) => z.toLowerCase().split('/').at(-1) === city);
    if (hit) return hit;
    throw new Error(`Unknown timezone "${tz}". Use an IANA name like "America/New_York" or "Asia/Tokyo" (for smaller places, the zone of the nearest big city).`);
  }
}

const describe = (d: Date, tz: string | undefined) =>
  `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'long', ...(tz && { timeZone: tz }) }).format(d)} (ISO ${d.toISOString()})`;

export const dateTime: Tool<{ timezone?: string; date?: string; add_days?: number; until?: string }> = {
  name: 'date_time',
  title: 'Date and time',
  risk: 'none',
  description:
    'Get the current date and time (optionally in an IANA timezone like "Asia/Tokyo"), add or subtract days from a date, or count days until a date. Use it instead of guessing today’s date.',
  parameters: {
    type: 'object',
    properties: {
      timezone: { type: 'string', description: 'IANA timezone ("Europe/London") or a major city ("Tokyo"). Omit for the user’s own local time.' },
      date: { type: 'string', description: 'Start date (YYYY-MM-DD). Omit for now.' },
      add_days: { type: 'number', description: 'Days to add (negative to subtract).' },
      until: { type: 'string', description: 'Target date (YYYY-MM-DD) to count days to.' },
    },
  },
  async run({ timezone, date, add_days, until }, ctx) {
    try {
      const tz = zone(timezone) ?? ctx?.user?.timezone;
      const parse = (s: string) => {
        const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s);
        if (Number.isNaN(d.getTime())) throw new Error(`Couldn't read the date "${s}". Use YYYY-MM-DD.`);
        return d;
      };
      const base = date ? parse(date) : new Date();
      const lines = [`${date ? 'Date' : 'Now'}: ${describe(base, tz)}`];
      if (typeof add_days === 'number' && Number.isFinite(add_days)) {
        const d = new Date(base.getTime() + Math.round(add_days) * 86_400_000);
        lines.push(`${add_days >= 0 ? '+' : ''}${Math.round(add_days)} days: ${describe(d, tz)}`);
      }
      if (until) {
        const days = Math.ceil((parse(until).getTime() - base.getTime()) / 86_400_000);
        lines.push(`Days until ${until}: ${days}`);
      }
      return { content: lines.join('\n') };
    } catch (err) {
      return errorResult(err);
    }
  },
};

// --- weather (Open-Meteo) ---------------------------------------------------------------

export type Place = { name: string; latitude: number; longitude: number; country?: string; admin1?: string; timezone?: string };

/** Place name → coordinates (Open-Meteo, free, no key). "Portland, Maine" prefers the matching region. */
export async function geocode(location: string, ctx: ToolContext): Promise<Place | null> {
  const f = ctx.fetch ?? fetch;
  const name = location.split(',')[0]!.trim();
  const geo = (await (await f(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '5', format: 'json' })}`, { signal: timeout(ctx) })).json()) as { results?: Place[] };
  const hint = location.split(',').slice(1).join(',').trim().toLowerCase();
  return geo.results?.find((r) => hint && `${r.admin1 ?? ''} ${r.country ?? ''}`.toLowerCase().includes(hint)) ?? geo.results?.[0] ?? null;
}

const WMO: Record<number, string> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'heavy freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'heavy freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'light showers', 81: 'showers', 82: 'violent showers',
  85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'severe thunderstorm with hail',
};

export const weather: Tool<{ location?: string; units?: string }> = {
  name: 'weather',
  title: 'Weather',
  risk: 'external',
  description: 'Current weather and a 7-day forecast for a place (city name, optionally with country). Omit location for the user’s own location. Free data from Open-Meteo.',
  parameters: {
    type: 'object',
    properties: {
      location: { type: 'string', description: 'Place name, e.g. "Lisbon" or "Portland, Maine". Omit for where the user is.' },
      units: { type: 'string', enum: ['metric', 'imperial'], description: 'Defaults to the user’s preference, else metric.' },
    },
  },
  async run({ location, units }, ctx) {
    const f = ctx.fetch ?? fetch;
    try {
      const mine: Place | null = !location?.trim() && ctx.user ? { name: ctx.user.name, latitude: ctx.user.latitude, longitude: ctx.user.longitude, timezone: ctx.user.timezone } : null;
      if (!location?.trim() && !mine) return { content: 'Which place? The user hasn’t set their location (Settings → General → Your location), so ask them.', isError: true };
      const place = mine ?? (await geocode(String(location), ctx));
      if (!place) return { content: `Couldn't find a place called "${location}".`, isError: true };
      const imperial = (units ?? ctx.user?.units) === 'imperial';
      const q = new URLSearchParams({
        latitude: String(place.latitude),
        longitude: String(place.longitude),
        current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        timezone: 'auto',
        forecast_days: '7',
        ...(imperial && { temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch' }),
      });
      const w = (await (await f(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: timeout(ctx) })).json()) as {
        current: Record<string, number>;
        daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[] };
      };
      const t = imperial ? '°F' : '°C';
      const c = w.current;
      const where = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
      const lines = [
        `Weather for ${where} (local time zone ${place.timezone ?? 'auto'}):`,
        `Now: ${c['temperature_2m']}${t} (feels like ${c['apparent_temperature']}${t}), ${WMO[c['weather_code']!] ?? 'unknown'}, humidity ${c['relative_humidity_2m']}%, wind ${c['wind_speed_10m']} ${imperial ? 'mph' : 'km/h'}.`,
        'Next 7 days:',
        ...w.daily.time.map(
          (d, i) =>
            `- ${d}: ${WMO[w.daily.weather_code[i]!] ?? '?'}, ${w.daily.temperature_2m_min[i]}–${w.daily.temperature_2m_max[i]}${t}${w.daily.precipitation_probability_max[i] != null ? `, ${w.daily.precipitation_probability_max[i]}% chance of precipitation` : ''}`,
        ),
      ];
      return { content: lines.join('\n'), citations: [{ url: 'https://open-meteo.com/', title: 'Open-Meteo' }] };
    } catch (err) {
      return errorResult(err);
    }
  },
};

// --- currency (Frankfurter / ECB) -------------------------------------------------------

export const currencyConvert: Tool<{ amount?: number; from: string; to: string; date?: string }> = {
  name: 'currency_convert',
  title: 'Currency conversion',
  risk: 'external',
  description: 'Convert between currencies using European Central Bank reference rates (updated each working day). Optional historical date.',
  parameters: {
    type: 'object',
    properties: {
      amount: { type: 'number', description: 'Defaults to 1.' },
      from: { type: 'string', description: 'ISO code, e.g. "USD"' },
      to: { type: 'string', description: 'ISO code(s), comma-separated, e.g. "EUR,GBP"' },
      date: { type: 'string', description: 'YYYY-MM-DD for a past rate. Omit for the latest.' },
    },
    required: ['from', 'to'],
  },
  async run({ amount, from, to, date }, ctx) {
    const f = ctx.fetch ?? fetch;
    try {
      const code = (s: string) => s.trim().toUpperCase();
      const src = code(String(from));
      const dst = String(to).split(',').map(code).filter((c) => c && c !== src);
      if (!/^[A-Z]{3}$/.test(src) || !dst.length || !dst.every((c) => /^[A-Z]{3}$/.test(c))) {
        return { content: 'Use three-letter currency codes, e.g. from "USD" to "EUR".', isError: true };
      }
      const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'latest';
      const amt = typeof amount === 'number' && Number.isFinite(amount) ? amount : 1;
      const res = await f(`https://api.frankfurter.dev/v1/${day}?${new URLSearchParams({ base: src, symbols: dst.join(','), amount: String(amt) })}`, { signal: timeout(ctx) });
      if (!res.ok) return { content: res.status === 404 ? `No rate for ${src} → ${dst.join(', ')} (ECB covers about 30 major currencies).` : `Rates service returned HTTP ${res.status}.`, isError: true };
      const j = (await res.json()) as { date: string; rates: Record<string, number> };
      const fmt = (n: number, c: string) => new Intl.NumberFormat('en', { style: 'currency', currency: c, maximumFractionDigits: 4 }).format(n);
      return {
        content: [`${fmt(amt, src)} on ${j.date} (ECB reference rate):`, ...Object.entries(j.rates).map(([c, v]) => `= ${fmt(v, c)}`)].join('\n'),
        citations: [{ url: 'https://www.frankfurter.app/', title: 'Frankfurter (ECB rates)' }],
      };
    } catch (err) {
      return errorResult(err);
    }
  },
};
