import type { PaymentMode } from '../payment-config';

export type PaymentOrder = {
  id: string; ticket: string; order_no: number; revision: number; total_paise: number; subtotal_paise: number; postage_paise: number;
  payment_status: 'pending' | 'expired' | 'review' | 'paid' | 'refunded'; stage: string; expires_at: string;
  payment_provider: 'razorpay' | 'manual_upi'; gateway_mode: PaymentMode | null;
  gateway_order_id: string | null; gateway_payment_id: string | null; gateway_refunded_paise: number;
  gateway_refund_pending: boolean; gateway_create_state: string; gateway_last_checked_at: string | null;
  customer_name: string; phone: string; email: string; checkout_proof_hash: string | null;
  notification_version?: number; whatsapp_opt_in?: boolean;
};
