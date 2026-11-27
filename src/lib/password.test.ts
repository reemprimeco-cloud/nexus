import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('verifies the right password and rejects others', async () => {
    const { hash, salt } = await hashPassword('tech-demo');
    expect(hash).not.toContain('tech-demo');
    expect(await verifyPassword('tech-demo', hash, salt)).toBe(true);
    expect(await verifyPassword('tech-dem0', hash, salt)).toBe(false);
    expect(await verifyPassword('', hash, salt)).toBe(false);
  });
  it('uses a fresh salt each time', async () => {
    const a = await hashPassword('same-password');
    const b = await hashPassword('same-password');
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });
});
