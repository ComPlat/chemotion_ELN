import expect from 'expect';
import sinon from 'sinon';
import { describe, it, afterEach } from 'mocha';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import { handleLoginSubmit, loginErrorMessage } from 'src/components/navigation/NavNewSession';

describe('NavNewSession', () => {
  describe('loginErrorMessage', () => {
    it('shows the message of the answer (400)', () => {
      expect(loginErrorMessage({ status: 400, message: 'Invalid Login or password.' }))
        .toEqual('Invalid Login or password.');
    });

    it('shows the error of a 401 that asks for no one-time code', () => {
      expect(loginErrorMessage({ status: 401, error: 'You have to confirm your email address before continuing.' }))
        .toEqual('You have to confirm your email address before continuing.');
    });

    it('asks to reload the page for an expired CSRF token (422)', () => {
      expect(loginErrorMessage({ status: 422, error: 'invalid_authenticity_token' }))
        .toEqual('Your session has expired. Please reload the page and log in again.');
    });

    it('has a message also for an answer without one', () => {
      expect(loginErrorMessage({ status: 500 })).toEqual('Login failed. Please try again later.');
    });
  });

  describe('handleLoginSubmit', () => {
    afterEach(() => sinon.restore());

    const submit = () => handleLoginSubmit({ form: { login: 'x', password: 'y' }, url: '/users/sign_in' });

    it('answers a network error with status 0', async () => {
      sinon.stub(UsersFetcher, 'submitAsForm').resolves(undefined);

      expect(await submit()).toEqual({ status: 0 });
    });

    it('reads a body that is no JSON as empty', async () => {
      sinon.stub(UsersFetcher, 'submitAsForm').resolves({ status: 500, json: () => Promise.reject(new Error('no JSON')) });

      expect(await submit()).toEqual({ status: 500 });
    });
  });
});
