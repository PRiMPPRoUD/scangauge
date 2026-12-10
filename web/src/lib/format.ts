/**
 * The gauge prints each reading with a fixed number of decimal places. OCR
 * returns a plain number, so "14.0" arrives as 14 and "0.00" as 0; formatting
 * with the metric's precision restores what the photo actually shows without
 * changing the stored value.
 */
const METRIC_DECIMALS: Record<string, number> = {
  'Boost Pressure': 1,
  'Manifold Pressure': 1,
  'Coolant Temp': 0,
  'Fuel Rail Pres': 0,
  'Ambient Temp': 0,
  'Barometric Pres': 2,
  'Engine RPM': 0,
  'Intake Temp': 0,
  'Fuel Flow': 2,
  'Fuel Level': 1,
  Speed: 0,
  'Battery Voltage': 1,
  'Ignition Timing': 1,
  'Engine Load': 0,
  'A/F B1S1': 2,
  'Cat Temp B1S1': 0,
  'Cat Temp B1S2': 0,
  'Trip Distance': 2,
  TFT: 0,
  'Instant KPL': 2,
  'Trip KPL': 2,
};

export function formatValue(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/\.?0+$/, '');
}

/** Format a reading the way its gauge cell prints it. */
export function formatMetricValue(metric: string, value: number): string {
  const decimals = METRIC_DECIMALS[metric];
  if (decimals === undefined) return formatValue(value);
  return value.toFixed(decimals);
}
