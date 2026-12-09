import expect from 'expect';
// RootStore before the components (circular import, see ElementCollectionLabels.spec.js)
import 'src/stores/mobx/RootStore';
import { isLocked } from 'src/apps/admin/UserManagement';

describe('UserManagement isLocked', () => {
  it('is false for an account without a lock', () => {
    expect(isLocked({ locked_at: null, locked_by_admin: false })).toBe(false);
  });

  it('is true for a lock after failed sign in attempts', () => {
    expect(isLocked({ locked_at: '2026-12-01T10:00:00Z', locked_by_admin: false })).toBe(true);
  });

  it('is true for a lock of an administrator, also without locked_at', () => {
    expect(isLocked({ locked_at: null, locked_by_admin: true })).toBe(true);
  });
});
