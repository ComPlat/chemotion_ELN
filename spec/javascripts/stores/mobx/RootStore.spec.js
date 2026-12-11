import expect from 'expect';
import { describe, it } from 'mocha';
import { rootStore } from 'src/stores/mobx/RootStore';

describe('RootStore', () => {
  describe('reset (sign out, account deletion)', () => {
    it('leaves a checked session of a guest behind', () => {
      const { userStore } = rootStore;
      userStore.setRole('Person');
      userStore.setDeviseErrorMessages('left over');

      rootStore.reset();

      expect(userStore.sessionChecked).toBe(true);
      expect(userStore.role).toEqual('Guest');
      expect(userStore.currentUser).toBeNull();
      expect(userStore.deviseErrorMessages).toEqual('');
    });
  });
});
