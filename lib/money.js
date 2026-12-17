// Currency list and money formatting with no React, so server code (emails, middleware) can use it too.

export const CURRENCIES = [
  { code: "USD", label: "US Dollar (USD)" },
  { code: "GBP", label: "British Pound (GBP)" },
  { code: "EUR", label: "Euro (EUR)" },
  { code: "NGN", label: "Nigerian Naira (NGN)" },
];

export function formatCurrency(value, currency = "USD", options = {}) {
  const code = CURRENCIES.some((item) => item.code === currency) ? currency : "USD";
  // A fixed locale keeps the server-rendered HTML and the browser identical (a browser set to
  // en-NG would otherwise print "US$0" where the server printed "$0" and React reports a hydration error).
  // narrowSymbol shows ₦ / $ / £ / € instead of "NGN" or "US$".
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: options.minimumFractionDigits ?? 0,
    maximumFractionDigits: options.maximumFractionDigits ?? 2,
    ...options,
  }).format(Number(value || 0));
}
