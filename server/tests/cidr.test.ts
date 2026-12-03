import { describe, expect, it } from 'vitest';
import { isIpv4InCidr, isPrelaunchRobotIp } from '../src/utils/cidr.js';
import { maskEmailAddress } from '../src/utils/email.js';

describe('pre-launch robot IP matching', () => {
  it('matches IPv4 and IPv4-mapped IPv6 addresses only within configured CIDRs', () => {
    expect(isIpv4InCidr('66.249.88.40', '66.249.64.0/19')).toBe(true);
    expect(isIpv4InCidr('::ffff:66.249.88.40', '66.249.64.0/19')).toBe(true);
    expect(isPrelaunchRobotIp('124.246.126.215', ['66.249.64.0/19'])).toBe(false);
  });
});

describe('email log masking', () => {
  it('keeps only the first local-part character and domain', () => {
    expect(maskEmailAddress('victim@gmail.com')).toBe('v***@gmail.com');
  });
});
