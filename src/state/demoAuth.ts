/**
 * DEMO accounts for testing the sign-in flow. This is NOT security: the
 * credentials ship in the client bundle and are shown on the login page.
 * Phase 2 replaces `authenticate` with a call to the real identity provider.
 */
import type { Role } from '../types';

export interface DemoAccount {
  employeeId: string;
  password: string;
  role: Role;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { employeeId: '100001', password: 'tech-demo', role: 'technician' },
  { employeeId: '200001', password: 'manager-demo', role: 'manager' },
];

export function authenticate(employeeId: string, password: string): Role | null {
  const match = DEMO_ACCOUNTS.find((a) => a.employeeId === employeeId.trim() && a.password === password);
  return match ? match.role : null;
}
