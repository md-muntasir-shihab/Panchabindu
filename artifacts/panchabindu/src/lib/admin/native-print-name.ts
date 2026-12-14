/** No customer information in browser Save as PDF suggestions. */
export function nativePrintName(orderNos: string[], includeInternal: boolean, now = new Date()): string {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now).replace(/-/g, '');
  const safeOrder = orderNos.length === 1 && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(orderNos[0])
    ? orderNos[0] : null;
  const type = includeInternal ? 'WITH-INTERNAL-SUMMARY' : 'CUSTOMER-COURIER';
  return safeOrder ? `PB_${date}_ORDER-${safeOrder}_${type}` : `PB_${date}_ORDERS-${orderNos.length}_${type}`;
}
