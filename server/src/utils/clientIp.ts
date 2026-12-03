import { isIP } from 'node:net';
import type { Request } from 'express';

type ClientIpHeaders = Readonly<Record<string, string | string[] | undefined>>;

export function getClientIp(req: Pick<Request, 'headers' | 'ip'>): string | undefined {
  return getClientIpFromHeaders(req.headers, req.ip);
}

export function getClientIpFromHeaders(headers: ClientIpHeaders, fallbackIp: string | undefined): string | undefined {
  const ip = parseClientIpHeader(headers['cf-connecting-ip'])
    ?? parseClientIpHeader(headers['true-client-ip'])
    ?? fallbackIp;
  return ip === undefined ? undefined : normalizeIpv4MappedIp(ip);
}

function parseClientIpHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value !== 'string' || /[\x00-\x1F\x7F]/.test(value)) return undefined;

  const ip = value.trim();
  if (value !== ip || ip.length === 0 || ip.length > 45 || /\s/.test(ip) || isIP(ip) === 0) return undefined;

  return normalizeIpv4MappedIp(ip);
}

function normalizeIpv4MappedIp(ip: string): string {
  return isIP(ip) === 6 && /^::ffff:/i.test(ip) ? ip.slice(7) : ip;
}
