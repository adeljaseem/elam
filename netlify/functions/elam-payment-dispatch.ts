import { dispatchPayments } from '../lib/payment-maintenance';

export default dispatchPayments;
export const config = { schedule: '*/5 * * * *' };
