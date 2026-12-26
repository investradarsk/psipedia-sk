import {
  canTransitionOrder,
  canTransitionPayment,
  type OrderStatus,
  type PaymentStatus,
} from "./shop-order-lifecycle.ts";

/**
 * Transactional state transitions as atomic conditional updates: the
 * WHERE clause pins the expected current status, so two concurrent
 * requests cannot both apply (double refund / double cancel). The caller
 * must check `changes === 1`; 0 means the race was lost or state moved.
 * Print-on-demand has no own stock, so no stock decrement exists; variant
 * availability is revalidated server-side at checkout instead.
 */
export function orderTransitionSql(from: OrderStatus, to: OrderStatus): string | null {
  if (!canTransitionOrder(from, to)) return null;
  return "UPDATE shop_orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?";
}
export function paymentTransitionSql(from: PaymentStatus, to: PaymentStatus): string | null {
  if (!canTransitionPayment(from, to)) return null;
  return "UPDATE shop_orders SET payment_status = ?, updated_at = ? WHERE id = ? AND payment_status = ?";
}
