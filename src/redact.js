const MASK = '[已隐藏]';

export function redact(input, secrets = []) {
  let text = String(input ?? '');
  const ordered = [...new Set(secrets.filter((item) => typeof item === 'string' && item.length >= 4))].sort(
    (a, b) => b.length - a.length,
  );
  for (const secret of ordered) text = text.split(secret).join(MASK);

  // Catch keys and credentials even if a secret was never registered with the logger.
  text = text.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***');
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${MASK}`);
  text = text.replace(
    /\b(passToken|serviceToken|password|pwd|api[_-]?key|authorization|ssecurity|nonce)\b(\s*[=:]\s*)(["']?)([^\s&;,"'}]+)/gi,
    (_match, key, separator) => `${key}${separator}${MASK}`,
  );
  text = text.replace(/(Cookie:\s*)[^\r\n]+/gi, `$1${MASK}`);
  return text;
}
