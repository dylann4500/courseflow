// The Telnyx outbound profile only reaches US and Canadian destinations. These +1
// area codes are Caribbean/Atlantic countries or US territories (billed as
// international, a common toll-fraud target) or non-geographic services.
const NON_CALLABLE_AREA_CODES = new Set([
  '242', '246', '264', '268', '284', '345', '441', '473', '649', '658', '664', '721', '758', '767', '784', '809', '829', '849', '868', '869', '876',
  '340', '670', '671', '684', '787', '939',
  '456', '622', '710',
]);

export function isCallablePhoneNumber(value: string) {
  const areaCode = value.match(/^\+1([2-9][0-8]\d)[2-9]\d{6}$/)?.[1];
  // N00/N11 are service codes; repeated-digit 5XX/8XX codes are personal-communications and toll-free.
  return !!areaCode && !NON_CALLABLE_AREA_CODES.has(areaCode) && !/^[2-9](?:00|11)$|^[58](\d)\1$/.test(areaCode);
}

export function normalizePhoneNumber(value: unknown) {
  const phoneNumber = typeof value === 'string' ? value.replace(/[\s().-]/g, '') : '';
  if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
    throw new Error('Enter a phone number with country code, such as +15105551234.');
  }
  if (!isCallablePhoneNumber(phoneNumber)) throw new Error('Courseflow can only call US and Canadian mobile numbers, such as +15105551234.');
  return phoneNumber;
}
