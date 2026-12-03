import { describe, expect, it } from 'vitest';

import { getClientIpFromHeaders } from '../src/utils/clientIp.js';

describe('client IP selection', () => {
  it('prefers a valid CF-Connecting-IP over the proxy-derived fallback', () => {
    expect(getClientIpFromHeaders({
      'cf-connecting-ip': '66.249.88.40',
      'x-forwarded-for': '172.70.1.1'
    }, '172.70.1.1')).toBe('66.249.88.40');
  });

  it('uses True-Client-IP when CF-Connecting-IP is absent or invalid', () => {
    expect(getClientIpFromHeaders({ 'true-client-ip': '74.125.1.1' }, '172.70.1.1')).toBe('74.125.1.1');
    expect(getClientIpFromHeaders({
      'cf-connecting-ip': 'not-an-ip',
      'true-client-ip': '74.125.1.1'
    }, '172.70.1.1')).toBe('74.125.1.1');
  });

  it('falls back to the Express-derived IP when trusted headers are absent', () => {
    expect(getClientIpFromHeaders({}, '66.249.88.40')).toBe('66.249.88.40');
    expect(getClientIpFromHeaders({}, '::ffff:66.249.88.40')).toBe('66.249.88.40');
    expect(getClientIpFromHeaders({}, undefined)).toBeUndefined();
  });

  it('accepts IPv6 literals and normalizes IPv4-mapped IPv6 literals', () => {
    expect(getClientIpFromHeaders({ 'cf-connecting-ip': '2001:db8::1' }, '172.70.1.1')).toBe('2001:db8::1');
    expect(getClientIpFromHeaders({ 'cf-connecting-ip': '::ffff:66.249.88.40' }, '172.70.1.1')).toBe('66.249.88.40');
  });

  it.each([
    'not-an-ip',
    '1.2.3.4, 66.249.1.1',
    '66.249.88.40:443',
    ' ',
    ' 66.249.88.40',
    'a'.repeat(46),
    '66.249.88.40\r\nX: y',
    '66.249. 88.40'
  ])('rejects an invalid CF-Connecting-IP value', (value) => {
    expect(getClientIpFromHeaders({ 'cf-connecting-ip': value }, '124.246.126.215')).toBe('124.246.126.215');
    expect(getClientIpFromHeaders({
      'cf-connecting-ip': value,
      'true-client-ip': '74.125.1.1'
    }, '124.246.126.215')).toBe('74.125.1.1');
  });

  it('rejects duplicate header arrays', () => {
    expect(getClientIpFromHeaders({ 'cf-connecting-ip': ['66.249.88.40', '66.249.88.40'] }, '124.246.126.215'))
      .toBe('124.246.126.215');
    expect(getClientIpFromHeaders({
      'cf-connecting-ip': ['66.249.88.40', '66.249.88.40'],
      'true-client-ip': '74.125.1.1'
    }, '124.246.126.215')).toBe('74.125.1.1');
  });
});
