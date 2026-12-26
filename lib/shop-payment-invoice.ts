/**
 * Deferred 2%: live payments and fiscal invoicing wait for the trade
 * licence. These adapter boundaries are the only integration points;
 * checkout/order logic must depend on them, never on a fake "paid" flag.
 * PENDING_LICENSE_INTEGRATION
 */
export const PENDING_LICENSE_INTEGRATION = "PENDING_LICENSE_INTEGRATION" as const;

export type PaymentRequest = {
  orderId: string;
  amountCents: number;
  currency: "EUR";
  idempotencyKey: string;
};
export type PaymentResult =
  | {
      status: "pending_manual_transfer";
      reference: string;
      integration: typeof PENDING_LICENSE_INTEGRATION;
    }
  | { status: "paid"; providerReference: string }
  | { status: "failed"; reason: string };

export interface PaymentProvider {
  readonly mode: "manual_transfer_stub" | "live";
  createPayment(request: PaymentRequest): Promise<PaymentResult>;
  /** Webhook handlers must verify signature and be idempotent by event id. */
  handleWebhook(
    rawBody: string,
    signature: string | null,
  ): Promise<{ eventId: string; applied: boolean }>;
}

/** Manual-transfer stub: never reports paid; an admin confirms receipt later. */
export const manualTransferPaymentProvider: PaymentProvider = {
  mode: "manual_transfer_stub",
  async createPayment(request) {
    if (!Number.isSafeInteger(request.amountCents) || request.amountCents < 1)
      return { status: "failed", reason: "Neplatná suma." };
    return {
      status: "pending_manual_transfer",
      reference: request.orderId,
      integration: PENDING_LICENSE_INTEGRATION,
    };
  },
  async handleWebhook() {
    throw new Error("Webhooky platieb zatiaľ nie sú aktívne (PENDING_LICENSE_INTEGRATION).");
  },
};

export type InvoiceDraft = {
  orderId: string;
  status: "deferred_draft";
  integration: typeof PENDING_LICENSE_INTEGRATION;
};
export interface InvoiceService {
  createInvoiceDraft(orderId: string): Promise<InvoiceDraft>;
}
/** Deferred hook: no fiscal document is generated before the licence. */
export const deferredInvoiceService: InvoiceService = {
  async createInvoiceDraft(orderId) {
    return { orderId, status: "deferred_draft", integration: PENDING_LICENSE_INTEGRATION };
  },
};
