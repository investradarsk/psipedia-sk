import { env } from "cloudflare:workers";
import type { PrintifyBindings, PrintifyCatalogue } from "@/lib/printify-catalog";
import { readPrintifyShippingEstimates } from "@/lib/printify-shipping";

/** Call ONLY after authenticating the Admin page. No checkout or public API. */
export async function readPrivateSupplierShipping(catalogue: PrintifyCatalogue) {
  return readPrintifyShippingEstimates(env as unknown as PrintifyBindings, catalogue);
}
