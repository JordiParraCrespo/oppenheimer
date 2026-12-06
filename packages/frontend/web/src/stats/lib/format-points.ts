const pointFormats = new Map<string, Intl.NumberFormat>();

/**
 * Points of a plan's window as people read them ("58.5", "31.25"); one
 * formatter per locale and precision.
 */
export function formatPoints(points: number, locale: string, fractionDigits = 1): string {
  const id = `${locale}:${fractionDigits}`;
  let format = pointFormats.get(id);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: fractionDigits });
    pointFormats.set(id, format);
  }
  return format.format(points);
}
