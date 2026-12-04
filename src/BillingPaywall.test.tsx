// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {Paywall} from './components/Landing';
import {PLANS_PUBLIC, PUBLIC_PLAN_CATALOG} from './billing-plans';
import {PLANS} from './server/stripe-plans';
import type {useGoogleAuth} from './auth/useGoogleAuth';
afterEach(cleanup);
it('all fixed public amounts/currencies are the server catalog amounts', () => {
  for (const plan of PLANS_PUBLIC) {
    expect(PLANS[plan.key].amount).toBe(PUBLIC_PLAN_CATALOG[plan.key].amount);
    expect(PLANS[plan.key].currency).toBe(plan.currency);
    expect(plan.price).toContain(`SGD ${plan.amount / 100}`);
  }
  expect(PLANS_PUBLIC.map(p=>p.amount)).toEqual([1000,10000,1000,10000]);
});
it('quarantined/review paywall disables every purchase but allows billing management', () => {
  const onBuy = vi.fn(), onManage = vi.fn();
  const account = {user: {uid: 'u', email: 'u@example.com'}, busy: false, signOut: vi.fn()} as unknown as ReturnType<typeof useGoogleAuth>;
  render(<Paywall account={account} entitlementError="" onRefresh={vi.fn()} onManage={onManage} busy="" onBuy={onBuy} notice="" underReview/>);
  expect(screen.getByRole('alert').textContent).toMatch(/Payment under review.*Contact the owner/);
  const buttons = screen.getAllByRole('button', {name:'Continue to Checkout'});
  expect(buttons).toHaveLength(4);
  for (const b of buttons) {expect((b as HTMLButtonElement).disabled).toBe(true); fireEvent.click(b);}
  expect(onBuy).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button',{name:'billing portal'})); expect(onManage).toHaveBeenCalledOnce();
});
