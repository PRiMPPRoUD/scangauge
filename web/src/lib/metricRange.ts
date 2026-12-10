/**
 * Plausible ranges for the readings shown on the gauge. They are deliberately
 * wide enough for real-world values but narrow enough that a lost decimal point
 * stands out: OCR often reads "9.4" as "94" or "12.7" as "127", and the raw
 * number is far outside what the sensor can physically report.
 */
export const METRIC_RANGES: Record<string, readonly [number, number]> = {
  'Boost Pressure': [-30, 40],
  'Manifold Pressure': [0, 30],
  'Coolant Temp': [-40, 150],
  'Fuel Rail Pres': [0, 3000],
  'Ambient Temp': [-40, 60],
  'Barometric Pres': [8, 16],
  'Engine RPM': [0, 7000],
  'Intake Temp': [-40, 100],
  'Fuel Flow': [0, 10],
  'Fuel Level': [0, 100],
  Speed: [0, 300],
  'Battery Voltage': [8, 16],
  'Ignition Timing': [-20, 60],
  'Engine Load': [0, 100],
  'A/F B1S1': [8, 22],
  'Cat Temp B1S1': [-40, 1000],
  'Cat Temp B1S2': [-40, 1000],
  'Trip Distance': [0, 10000],
  TFT: [-40, 150],
  'Instant KPL': [0, 50],
  'Trip KPL': [0, 50],
};

export function withinRange(value: number, [min, max]: readonly [number, number]): boolean {
  return value >= min && value <= max;
}

/**
 * Recover a decimal point Tesseract dropped. If a reading is outside the range
 * the metric can physically take, try shifting it by 10/100/1000 and take the
 * first result that fits. Readings already in range are returned untouched.
 */
export function correctValueForMetric(metric: string, value: number): number {
  const range = METRIC_RANGES[metric];
  if (!range || !Number.isFinite(value) || withinRange(value, range)) return value;

  for (const factor of [10, 100, 1000]) {
    const scaled = value / factor;
    if (withinRange(scaled, range)) {
      // Round away floating-point noise from the division (12.7, 1.37, ...).
      return Number(scaled.toFixed(4));
    }
  }

  return value;
}
