/**
 * Demo sign-in data. Technician accounts live in the store (managed by the
 * manager, passwords hashed); the manager account is a fixed demo account.
 * None of this is server-side security — Phase 2 moves sign-in to a server.
 */
import type { Role } from '../types';

export interface DemoAccount {
  employeeId: string;
  password: string;
  role: Role;
}

export const DEMO_MANAGER: DemoAccount = { employeeId: '200001', password: 'manager-demo', role: 'manager' };

/** Shown on the sign-in page so testers can fill them in. */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { employeeId: '100001', password: 'tech-demo', role: 'technician' },
  DEMO_MANAGER,
];
