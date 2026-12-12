/** Native app links are a handoff, not proof that a message was delivered. */
export function messageAppLinks(phone: string, text: string, ios: boolean): { whatsapp: string; sms: string } | null {
  if (!/^01[3-9]\d{8}$/.test(phone) || !text.trim()) return null;
  return {
    whatsapp: `https://wa.me/88${phone}?text=${encodeURIComponent(text.trim())}`,
    // Apple only documents sms:<number>; query/body parameters are not supported on iOS.
    sms: `sms:${phone}${ios ? '' : `?body=${encodeURIComponent(text.trim())}`}`,
  };
}