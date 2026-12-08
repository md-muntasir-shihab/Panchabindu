/** Customer-provided delivery fields from the order print DTO, not courier routing metadata. */
export interface PrintAddressFields {
  streetAddress?: string;
  recipientArea?: string;
  upazilaNameBn?: string;
  districtNameBn?: string;
  divisionNameBn?: string;
  postOffice?: string;
  postCode?: string;
}

/** Keep every available address component; do not synthesize missing values. */
export function formatPrintAddress(address: PrintAddressFields): string {
  return [
    address.streetAddress,
    address.recipientArea,
    address.upazilaNameBn,
    address.districtNameBn,
    address.divisionNameBn,
    address.postOffice,
    address.postCode,
  ].map((part) => part?.trim()).filter(Boolean).join(', ');
}
