import 'server-only';
import { FormError } from './http';
import { checkoutDatabaseDiagnostic } from './checkout-diagnostics';

export function checkoutStorageError(error: unknown, phase: 'recovery' | 'placement' | 'result' | 'review') {
  const diagnostic = checkoutDatabaseDiagnostic(error);
  // Only fixed messages and a validated SQLSTATE/PostgREST code are logged.
  // Upstream messages can contain SQL values or private customer information.
  console.error('[ELAM checkout]', JSON.stringify({ phase, code: diagnostic.code,
    databaseCode: diagnostic.databaseCode, action: diagnostic.action }));
  return new FormError(diagnostic.message, 503, diagnostic.code);
}
