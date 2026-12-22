/* global describe, it, beforeEach, afterEach */

import expect from 'expect';
import sinon from 'sinon';
import { addMiddleware } from 'mobx-state-tree';

// Initialize Component before the fetcher/store cycle re-enters Sample.
import 'src/models/Component';
import ApiClient from 'src/api_clients/ChemotionApiClient';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';
import { rootStore } from 'src/stores/mobx/RootStore';
import alt from 'src/stores/alt/alt';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';

describe('GenericElsFetcher', () => {
  let sandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('update', () => {
    let genericEl;
    let uploadAttachments;
    let put;
    let uploadGenericFiles;
    let updateWellplates;
    let fetchById;
    const reloaded = { id: 7, reloaded: true };

    beforeEach(() => {
      genericEl = {
        id: 7,
        container: {},
        wellplateIDs: [3],
        serialize: () => ({ id: 7 }),
      };
      uploadAttachments = sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
      put = sandbox.stub(ApiClient, 'putJson').resolves({ element: { id: 7 } });
      uploadGenericFiles = sandbox.stub(GenericElsFetcher, 'uploadGenericFiles').resolves();
      updateWellplates = sandbox.stub(GenericElsFetcher, 'updateWellplates').resolves();
      fetchById = sandbox.stub(GenericElsFetcher, 'fetchById').resolves(reloaded);
    });

    it('stores the properties before uploading the field files, then reloads the element', async () => {
      const saved = await GenericElsFetcher.update(genericEl);

      sinon.assert.calledOnceWithExactly(put, '/api/v1/generic_elements/7', { body: { id: 7 } });
      sinon.assert.calledOnceWithExactly(uploadGenericFiles, genericEl, 7, 'Element', true, true);
      sinon.assert.calledOnceWithExactly(updateWellplates, 7, [3]);
      sinon.assert.callOrder(uploadAttachments, put, uploadGenericFiles, updateWellplates, fetchById);
      expect(saved).toBe(reloaded);
    });

    it('does not start the upload while the PUT is pending', async () => {
      let finishPut;
      put.callsFake(() => new Promise((resolve) => { finishPut = resolve; }));
      const updating = GenericElsFetcher.update(genericEl);
      await new Promise((resolve) => setTimeout(resolve, 0));

      sinon.assert.calledOnce(put);
      sinon.assert.notCalled(uploadGenericFiles);
      finishPut({ element: { id: 7 } });
      await updating;
      sinon.assert.calledOnce(uploadGenericFiles);
    });

    [
      ['answers with an error', { error: '422 Unprocessable Entity' }],
      ['resolves undefined', undefined],
    ].forEach(([what, failed]) => {
      it(`rejects without uploading or reloading when the PUT ${what}`, async () => {
        put.resolves(failed);

        await expect(GenericElsFetcher.update(genericEl)).rejects.toThrow(new Error(failed?.error));
        sinon.assert.notCalled(uploadGenericFiles);
        sinon.assert.notCalled(updateWellplates);
        sinon.assert.notCalled(fetchById);
      });
    });
  });

  describe('uploadGenericFiles', () => {
    const element = { segments: [{ segment_klass_id: 1, files: [{ uid: 'u1' }] }] };
    let upload;
    let notify;
    let stopNotifications;

    beforeEach(() => {
      sandbox.stub(GenericElsFetcher, 'prepareUploadData').returns('form data');
      upload = sandbox.stub(ApiClient, 'postFormData');
      notify = sandbox.spy();
      stopNotifications = addMiddleware(rootStore.notificationsStore, (call, next, abort) => {
        if (call.name === 'add') {
          notify(...call.args);
          abort(undefined);
        } else {
          next(call);
        }
      });
    });

    afterEach(() => {
      stopNotifications();
    });

    it('does not warn when the upload succeeds', async () => {
      upload.resolves(true);

      expect(await GenericElsFetcher.uploadGenericFiles(element, 5, 'Sample')).toBe(true);
      sinon.assert.calledOnceWithExactly(
        upload,
        '/api/v1/generic_elements/upload_generics_files',
        { body: 'form data' },
      );
      sinon.assert.notCalled(notify);
    });

    [
      ['answers with an error', { error: 'Error while uploading files.' }],
      ['resolves undefined', undefined],
    ].forEach(([what, failed]) => {
      it(`warns once and still resolves when the upload ${what}`, async () => {
        upload.resolves(failed);

        expect(await GenericElsFetcher.uploadGenericFiles(element, 5, 'Sample')).toBe(failed);
        sinon.assert.calledOnce(notify);
        expect(notify.firstCall.args[0]).toMatchObject({ title: 'Files not uploaded', level: 'warning' });
      });
    });

    it('neither uploads nor warns when there is nothing to upload', async () => {
      expect(await GenericElsFetcher.uploadGenericFiles({ segments: [] }, 5, 'Sample')).toBe(true);
      sinon.assert.notCalled(upload);
      sinon.assert.notCalled(notify);
    });
  });

  describe('hasSegmentFiles', () => {
    it('is true only when a segment holds files to upload', () => {
      expect(GenericElsFetcher.hasSegmentFiles({})).toBe(false);
      expect(GenericElsFetcher.hasSegmentFiles({ segments: [{ files: [] }, {}] })).toBe(false);
      expect(GenericElsFetcher.hasSegmentFiles({ segments: [{ files: [] }, { files: [{ uid: 'u1' }] }] })).toBe(true);
    });
  });

  describe('create', () => {
    [
      ['answers with an error', { error: '422 Unprocessable Entity' }],
      ['resolves undefined', undefined],
    ].forEach(([what, failed]) => {
      it(`rejects without uploading when the POST ${what}`, async () => {
        sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
        sandbox.stub(ApiClient, 'postJson').resolves(failed);
        const uploadGenericFiles = sandbox.stub(GenericElsFetcher, 'uploadGenericFiles').resolves();
        const fetchById = sandbox.stub(GenericElsFetcher, 'fetchById').resolves();

        await expect(GenericElsFetcher.create({ container: {}, serialize: () => ({}) }))
          .rejects.toThrow(new Error(failed?.error));
        sinon.assert.notCalled(uploadGenericFiles);
        sinon.assert.notCalled(fetchById);
      });
    });
  });

  describe('ElementActions save failures', () => {
    let notify;
    let stopNotifications;

    beforeEach(() => {
      notify = sandbox.spy();
      stopNotifications = addMiddleware(rootStore.notificationsStore, (call, next, abort) => {
        if (call.name === 'add') {
          notify(...call.args);
          abort(undefined);
        } else {
          next(call);
        }
      });
    });

    afterEach(() => {
      stopNotifications();
    });

    const locked = 'Locked while an external app uses this data';
    [
      ['the server message', new Error(locked), locked],
      ['a fallback', new Error(), 'Please try again.'],
    ].forEach(([what, error, message]) => {
      [
        ['updateGenericEl', 'update', 'Could not save element'],
        ['createGenericEl', 'create', 'Could not create element'],
      ].forEach(([action, fetcherMethod, title]) => {
        it(`${action} shows an error with ${what} when the save fails, and dispatches nothing`, async () => {
          sandbox.stub(GenericElsFetcher, fetcherMethod).rejects(error);
          const dispatch = sandbox.spy(alt, 'dispatch');
          const stopLoading = sandbox.stub(LoadingActions, 'stop');

          await ElementActions[action]({ id: 7 }, true);

          sinon.assert.calledOnceWithMatch(notify, { title, message, level: 'error' });
          sinon.assert.notCalled(dispatch);
          sinon.assert.calledOnce(stopLoading);
        });
      });
    });
  });
});
