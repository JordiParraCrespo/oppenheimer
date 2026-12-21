import { MathError } from './errors';

const BY_MINOR_UNITS: Record<0 | 2 | 3 | 4, string> = {
  0: 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF',
  2: [
    'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP',
    'BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB',
    'EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES',
    'KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR',
    'MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD',
    'RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP',
    'TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XCD XCG YER ZAR ZMW ZWG',
  ].join(' '),
  3: 'BHD IQD JOD KWD LYD OMR TND',
  4: 'CLF UYW',
};

/**
 * ISO 4217 list one, the codes with minor units: each code and the digits its
 * amounts carry after the point. Funds and metals without a minor unit (XAU,
 * XDR, …) and withdrawn codes are not money here.
 */
export const CURRENCY_MINOR_UNITS: ReadonlyMap<string, number> = new Map(
  Object.entries(BY_MINOR_UNITS).flatMap(([units, codes]) =>
    codes.split(' ').map((code) => [code, Number(units)] as const),
  ),
);

export function isCurrency(value: unknown): value is string {
  return typeof value === 'string' && CURRENCY_MINOR_UNITS.has(value);
}

/** The digits after the point an amount in `currency` carries; throws on an unknown code. */
export function minorUnits(currency: string): number {
  const units = typeof currency === 'string' ? CURRENCY_MINOR_UNITS.get(currency) : undefined;
  if (units === undefined) {
    throw new MathError(
      'unknown_currency',
      `Not an ISO 4217 currency code with minor units: ${JSON.stringify(String(currency).slice(0, 16))}`,
    );
  }
  return units;
}
