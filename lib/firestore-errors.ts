export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export const FRIENDLY_GENERIC_ERROR = 'Something went wrong. Please try again.';

export function getFriendlyFirestoreMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  const lower = raw.toLowerCase();
  if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
    return 'You appear to be offline. Check your connection and try again.';
  }
  if (lower.includes('quota')) {
    return 'Service is temporarily busy. Please try again shortly.';
  }
  return FRIENDLY_GENERIC_ERROR;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  _path: string | null
): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || 'unknown')
      : 'unknown';
  console.error(`[OUTS11 Data Sync] ${operationType} failed (${code}).`);
  throw new Error(getFriendlyFirestoreMessage(error));
}
