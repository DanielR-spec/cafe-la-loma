const normalizeText = (value, maxLength) => {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (
    normalized.length === 0 ||
    normalized.length > maxLength ||
    /[\u0000-\u001f\u007f]/.test(normalized)
  ) {
    return null;
  }
  return normalized;
};

export const normalizeShippingDetails = shipping => {
  if (!shipping || typeof shipping !== 'object' || Array.isArray(shipping)) return null;

  const recipientName = normalizeText(shipping.recipientName, 120);
  const address = normalizeText(shipping.address, 250);
  const city = normalizeText(shipping.city, 100);
  const department = normalizeText(shipping.department, 100);
  const email = normalizeText(shipping.email, 254);
  const phone = normalizeText(shipping.phone, 25);
  const [, countryCode, number] = phone?.match(/^\+([1-9]\d{0,3}) ([0-9().\s-]+)$/) ?? [];
  const numberDigits = number?.replace(/\D/g, '') ?? '';

  if (
    !recipientName ||
    !address ||
    !city ||
    !department ||
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !countryCode ||
    numberDigits.length < 7 ||
    countryCode.length + numberDigits.length > 15
  ) {
    return null;
  }

  return {
    recipient_name: recipientName,
    address,
    city,
    department,
    phone,
    email
  };
};
