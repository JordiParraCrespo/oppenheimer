/** One number formatter per locale, kept: `Intl` formatters are costly to build, so never one per render. */
const formatters = new Map<string, Intl.NumberFormat>();

/** Whole counts in `locale`'s grouping ("1,000", "1.000"). */
export function countFormatter(locale: string): Intl.NumberFormat {
  let formatter = formatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    formatters.set(locale, formatter);
  }
  return formatter;
}
