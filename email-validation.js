// Shared browser/server policy: one practical, ASCII mailbox with a public domain.
// Normalize surrounding spaces and domain case only; never guess a misspelled address.
export function normalizeEmail(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const email = value.trim();
  if (!email || email.length > 254) return null;
  const parts = email.split('@');
  if (parts.length !== 2) return null;
  const [local, domain] = parts;
  if (!local || local.length > 64 || !/^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*$/i.test(local)) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return null;
  if (labels.at(-1).length < 2 || /^\d+$/.test(labels.at(-1))) return null;
  return `${local}@${domain.toLowerCase()}`;
}
export function emailError(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Enter your email address.';
  return normalizeEmail(value) ? '' : 'Enter a valid email address, such as name@example.com.';
}
