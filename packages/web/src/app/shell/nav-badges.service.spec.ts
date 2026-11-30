import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { Role } from '@tslen-workhub/shared';
import { NavBadgesService } from './nav-badges.service';
import { PendingService } from '../services/pending.service';

describe('NavBadgesService', () => {
  let pending: { pendingCount: BehaviorSubject<number>; getPendingData: jest.Mock; setCreativePendingCount: jest.Mock };

  beforeEach(() => {
    pending = {
      pendingCount: new BehaviorSubject<number>(null as never),
      getPendingData: jest.fn(() => of([{}, {}, {}])),
      setCreativePendingCount: jest.fn((n: number) => pending.pendingCount.next(n)),
    };
    TestBed.configureTestingModule({ providers: [{ provide: PendingService, useValue: pending }] });
  });

  // The old pcoded nav item showed the open request count on Pending (#22 lost it).
  it('seeds the Pending count for Company admins and Managers', () => {
    const badges = TestBed.inject(NavBadgesService);
    badges.load(Role.Manager);

    expect(pending.setCreativePendingCount).toHaveBeenCalledWith(3, true);
    expect(badges.badges()['pending']).toBe(3);
  });

  it('follows live changes, e.g. after a request is approved', () => {
    const badges = TestBed.inject(NavBadgesService);
    badges.load(Role.Admin);

    pending.pendingCount.next(2);

    expect(badges.badges()['pending']).toBe(2);
  });

  it('does not ask for pending data for roles that cannot see the Pending page', () => {
    const badges = TestBed.inject(NavBadgesService);
    badges.load(Role.User);
    badges.load(Role.Superadmin);

    expect(pending.getPendingData).not.toHaveBeenCalled();
    expect(badges.badges()['pending']).toBeFalsy();
  });
});
