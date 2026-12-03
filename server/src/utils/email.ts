export function maskEmailAddress(value: string): string {
  const [local, domain] = value.trim().split('@');
  if (!local || !domain) return '***';
  return `${local.charAt(0)}***@${domain}`;
}

export function emailErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Email delivery failed';
  return message.replace(/[\r\n]+/g, ' ').slice(0, 240);
}
