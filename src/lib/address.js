// Indian states and union territories, for the organization address form.
export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  // Union territories
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
]

// Same rule as the backend: 6 digits, not starting with 0. Empty = not given.
export const isValidPincode = (v) => !v || /^[1-9][0-9]{5}$/.test(String(v).replace(/\s+/g, ''))

// "Bengaluru, Karnataka 560038" — the locality line under the street address.
export function localityLine({ city, state, pincode } = {}) {
  const place = [city, state].filter(Boolean).join(', ')
  return [place, pincode].filter(Boolean).join(' ')
}

// Full one-line address for search and tooltips.
export function fullAddress(org = {}) {
  return [org.address, localityLine(org)].filter(Boolean).join(', ')
}
