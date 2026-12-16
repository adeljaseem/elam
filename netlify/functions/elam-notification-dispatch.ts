import { dispatchNotifications } from '../lib/notification-maintenance';

export default dispatchNotifications;
export const config = { schedule: '*/5 * * * *' };
