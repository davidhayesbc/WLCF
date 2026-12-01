export const detailGroups = [
  { title: 'Visit', fields: [
    { key: 'lake', label: 'Lake name', hint: 'Use a fictional lake for this test.' },
    { key: 'site', label: 'Sampling site description', hint: 'Dock, buoy, or other landmark' },
    { key: 'date', label: 'Sampling date (YYYY-MM-DD)', hint: 'Use the original local sampling date.' },
    { key: 'time', label: 'Sampling time (24-hour)', hint: 'HH:MM, or HH:MM:SS if recorded' },
    { key: 'initials', label: 'Volunteer initials', hint: 'Set in app setup; copied when the visit is created.', readOnly: true },
    { key: 'hours', label: 'Estimated total volunteer time (hours)', hint: 'Include prep through submission.', kind: 'decimal' },
  ] },
  { title: 'Conditions', fields: [
    { key: 'cloud', label: 'Cloud cover (0–10 tenths)', hint: '0 is clear; 10 is fully covered.', kind: 'decimal' },
    { key: 'windDirection', label: 'Wind direction', optionKey: true, allowCustom: true },
    { key: 'windSpeed', label: 'Wind speed', optionKey: true },
    { key: 'surface', label: 'Surface water condition', optionKey: true, allowCustom: true },
    { key: 'airTemp', label: 'Air temperature (°C)', hint: 'Instrument accuracy: ±0.1 °C for YSI or ±0.5 °C for a thermometer.', kind: 'decimal' },
    { key: 'airInstrument', label: 'Air temperature instrument', optionKey: true, allowCustom: true },
    { key: 'conditionsNotes', label: 'Conditions notes', hint: 'Example: smoke haze with no clouds' },
  ] },
  { title: 'Water & instrument', fields: [
    { key: 'anchored', label: 'Anchored?', optionKey: true },
    { key: 'lakeDepth', label: 'Lake depth at site (m)', hint: 'Record to 0.01 m when available.', kind: 'decimal' },
    { key: 'secchiDown', label: 'Secchi disappearing depth (m)', kind: 'decimal' },
    { key: 'secchiUp', label: 'Secchi reappearing depth (m)', kind: 'decimal' },
    { key: 'secchiReported', label: 'Reported Secchi average (m)', hint: 'If the form only gives the average, enter it here. Do not invent the two readings.', kind: 'decimal' },
    { key: 'ysiPostCal', label: 'YSI post-calibration value (%)', hint: 'Record the displayed value; 100% is not a maximum.', kind: 'decimal' },
    { key: 'ysiBarometer', label: 'YSI barometer reading', kind: 'decimal' },
    { key: 'ysiBarometerUnit', label: 'Barometer unit', hint: 'Copy the unit from the instrument or form if known.', optionKey: true, allowCustom: true },
  ] },
] as const;

export type DetailField = typeof detailGroups[number]['fields'][number];
export type DetailKey = DetailField['key'];
export type VisitDetails = Partial<Record<DetailKey, string>>;
export type OptionKey = Extract<DetailField, { optionKey: true }>['key'];
const defaults: Readonly<Record<OptionKey, readonly string[]>> = {
  windDirection: ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'],
  windSpeed: ['Calm', 'Low', 'Medium', 'High'],
  surface: ['Flat', 'Ripple', 'Chop', 'Rough'],
  airInstrument: ['YSI', 'Thermometer'],
  anchored: ['Yes', 'No'],
  ysiBarometerUnit: ['mmHg', 'hPa', 'kPa', 'mbar'],
};

export function optionsFor(key: OptionKey, config: unknown): readonly string[] {
  if (!config || typeof config !== 'object' || !Object.hasOwn(config, key)) return defaults[key];
  const raw: unknown = (config as Record<string, unknown>)[key];
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 16 ||
    !raw.every(item => typeof item === 'string' && item.length > 0 && item.length <= 40 &&
      item === item.trim() && !/[\u0000-\u001f\u007f]/.test(item) && !/^(other|not recorded)$/i.test(item)) ||
    new Set(raw.map(item => item.toLowerCase())).size !== raw.length) return defaults[key];
  return raw;
}

const allowed = new Set<string>(detailGroups.flatMap(group => group.fields.map(field => field.key)));
const number = (s: string | undefined) => s?.trim() && /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(s.trim())
  ? Number(s.trim().replace(',', '.')) : NaN;

export function validVisitDetails(value: unknown): value is VisitDetails {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, raw]) => allowed.has(key) && typeof raw === 'string' && raw.length <= 256);
}

export function secchiAverage(details: VisitDetails): string | null {
  const down = number(details.secchiDown);
  const up = number(details.secchiUp);
  return Number.isFinite(down) && Number.isFinite(up) && down >= 0 && up >= 0
    ? ((down + up) / 2).toFixed(2) : null;
}

export function detailWarning(field: DetailField, raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (field.key === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)) ||
      new Date(text).toISOString().slice(0, 10) !== text) return 'Use a valid date in YYYY-MM-DD format.';
  }
  if (field.key === 'time' && !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(text))
    return 'Use 24-hour time, for example 10:40.';
  if ('kind' in field) {
    const parsed = number(text);
    if (!Number.isFinite(parsed)) return 'Use a number; any unfinished entry is kept.';
    if (field.key === 'cloud' && (!Number.isInteger(parsed) || parsed < 0 || parsed > 10))
      return 'Enter whole tenths from 0 to 10. Put haze or smoke in Conditions notes.';
    if (field.key !== 'airTemp' && parsed < 0) return 'Check the negative value; the original is kept.';
  }
  return null;
}

/** Local station clock at visit creation; no network and no UTC/device-zone substitution. */
export function samplingDefaults(now: Date, timeZone: string): Pick<VisitDetails, 'date' | 'time'> {
  try {
    if (!timeZone || !Number.isFinite(now.getTime())) return {};
    const format = new Intl.DateTimeFormat('en-CA', {
      timeZone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric',
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const parts = Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]));
    const { year, month, day, hour, minute } = parts;
    if (!year || !month || !day || !hour || !minute) return {};
    return { date: `${year.padStart(4, '0')}-${month}-${day}`, time: `${hour}:${minute}` };
  } catch {
    // Leave the fields blank and editable if the device cannot format the station zone.
    return {};
  }
}

const windPoints: ReadonlyMap<string, string> = new Map([
    ['north', '↑'], ['n', '↑'], ['northeast', '↗'], ['ne', '↗'], ['east', '→'], ['e', '→'],
    ['southeast', '↘'], ['se', '↘'], ['south', '↓'], ['s', '↓'], ['southwest', '↙'], ['sw', '↙'],
    ['west', '←'], ['w', '←'], ['northwest', '↖'], ['nw', '↖'],
]);

/** Compass points to where the wind comes from; labels and stored values stay unchanged. */
export function windArrow(label: string): string | undefined {
  return windPoints.get(label.trim().toLowerCase().replace(/[\s-]+/g, ''));
}
