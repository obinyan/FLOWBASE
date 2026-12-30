// Phone numbers in any format → one comparable form.
// "0803 123 4567", "+234 803-123-4567", "2348031234567" and "803 123 4567" all become "2348031234567".
// Numbers that already carry another country code (starting with +) keep it.

const DEFAULT_COUNTRY = "234"; // Nigeria

export function phoneDigits(raw, country = DEFAULT_COUNTRY) {
  const text = String(raw || "").trim();
  if (!text) return "";
  let digits = text.replace(/\D/g, "");
  if (!digits) return "";
  if (text.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith(country)) return digits;
  if (digits.startsWith("0")) return country + digits.slice(1);
  if (digits.length === 10 && country === DEFAULT_COUNTRY) return country + digits; // 8031234567
  return digits;
}

// The last 10 digits identify a Nigerian line however it was typed; used for duplicate checks.
export const phoneKey = (raw) => {
  const digits = phoneDigits(raw);
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

export const looksLikePhone = (text) => /^[\s+()\-.\d]{6,}$/.test(String(text || "").trim()) && String(text).replace(/\D/g, "").length >= 6;

export const telLink = (raw) => { const digits = phoneDigits(raw); return digits ? `tel:+${digits}` : ""; };
export const whatsappLink = (raw) => { const digits = phoneDigits(raw); return digits ? `https://wa.me/${digits}` : ""; };

// True when what someone typed is a phone number (any format) that matches this saved number.
export function matchesPhone(saved, typed) {
  const text = String(typed || "").trim();
  const digits = text.replace(/\D/g, "");
  if (!saved || digits.length < 4 || !/^[\s+()\-.\d]+$/.test(text)) return false;
  const wanted = digits.length >= 10 ? phoneDigits(text).slice(-10) : digits.replace(/^0/, "").replace(/^234/, "");
  return phoneDigits(saved).includes(wanted);
}
