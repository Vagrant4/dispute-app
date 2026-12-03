function ipv4ToNumber(value: string): number | null {
  const normalized = value.startsWith('::ffff:') ? value.slice(7) : value;
  const parts = normalized.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = (result * 256) + octet;
  }
  return result >>> 0;
}

export function isIpv4InCidr(ip: string | undefined, cidr: string): boolean {
  if (!ip) return false;
  const [network, prefixText] = cidr.trim().split('/');
  const prefix = Number(prefixText);
  const ipNumber = ipv4ToNumber(ip);
  const networkNumber = network ? ipv4ToNumber(network) : null;
  if (ipNumber === null || networkNumber === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipNumber & mask) === (networkNumber & mask);
}

export function isPrelaunchRobotIp(ip: string | undefined, cidrs: readonly string[]): boolean {
  return cidrs.some((cidr) => isIpv4InCidr(ip, cidr));
}
