// Client-safe: no database or Node imports.
/** Payment type (column B of the bank file) for Karigar and Staff payments. */
export const PAY_PRODUCT_CODE = "PAY";

/** Payment types that the person can choose for column B on the Instant screen. The first one is the default. */
export const PAYMENT_MODES = ["ACH", PAY_PRODUCT_CODE] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const DEFAULT_PAYMENT_MODE: PaymentMode = "ACH";

export function isPaymentMode(value: unknown): value is PaymentMode {
  return typeof value === "string" && (PAYMENT_MODES as readonly string[]).includes(value);
}
