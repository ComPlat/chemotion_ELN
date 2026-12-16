/* global describe, it, beforeEach, afterEach */

import expect from 'expect';
import sinon from 'sinon';

import ApiClient from 'src/api_clients/ChemotionApiClient';
import AnnotationsFetcher from 'src/fetchers/AnnotationsFetcher';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';
import ReactionsFetcher from 'src/fetchers/ReactionsFetcher';
import ResearchPlansFetcher from 'src/fetchers/ResearchPlansFetcher';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';
import ScreensFetcher from 'src/fetchers/ScreensFetcher';

const fetchers = [
  {
    name: 'SamplesFetcher',
    fetcher: SamplesFetcher,
    type: 'Sample',
    responseKey: 'sample',
    path: '/api/v1/samples/5',
    toElement: 'sampleElement',
    uploadArgs: [],
  },
  {
    name: 'ReactionsFetcher',
    fetcher: ReactionsFetcher,
    type: 'Reaction',
    responseKey: 'reaction',
    path: '/api/v1/reactions/5',
    toElement: 'reactionElement',
    uploadArgs: [],
    rejectsOnError: true,
  },
  {
    name: 'ScreensFetcher',
    fetcher: ScreensFetcher,
    type: 'Screen',
    responseKey: 'screen',
    path: '/api/v1/screens/5',
    toElement: 'screenElement',
    uploadArgs: [],
  },
  {
    name: 'ResearchPlansFetcher',
    fetcher: ResearchPlansFetcher,
    type: 'ResearchPlan',
    responseKey: 'research_plan',
    path: '/api/v1/research_plans/5',
    toElement: 'researchPlanElement',
    uploadArgs: [true],
  },
];

const segmentWithFile = { segment_klass_id: 1, files: [{ uid: 'browser-uid' }] };

const buildElement = (segments) => ({
  id: 5,
  container: {},
  products: [],
  segments,
  serialize: () => ({ id: 5 }),
  convertTemporaryImageFieldsInBody: () => {},
});

fetchers.forEach(({
  name, fetcher, type, responseKey, path, toElement, uploadArgs, rejectsOnError = false,
}) => {
  describe(`${name} and segment file uploads`, () => {
    let sandbox;
    let put;
    let post;
    let uploadGenericFiles;
    let fetchById;
    const saveResponse = { [responseKey]: { id: 5 } };
    const fromResponse = { from: 'response' };
    const reloaded = { from: 'reload' };

    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
      sandbox.stub(AnnotationsFetcher, 'updateAnnotationsInContainer').resolves();
      sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
      sandbox.stub(ReactionsFetcher, 'updateAnnotationsInReaction').resolves();
      sandbox.stub(ResearchPlansFetcher, 'researchPlanAttachments').resolves();
      put = sandbox.stub(ApiClient, 'putJson').resolves(saveResponse);
      post = sandbox.stub(ApiClient, 'postJson').resolves({ [responseKey]: { id: 9 } });
      uploadGenericFiles = sandbox.stub(GenericElsFetcher, 'uploadGenericFiles').resolves();
      fetchById = sandbox.stub(fetcher, 'fetchById').resolves(reloaded);
      sandbox.stub(fetcher, toElement).returns(fromResponse);
    });

    afterEach(() => {
      sandbox.restore();
    });

    describe('update', () => {
      it('sends the PUT before uploading the segment files, then reloads the element', async () => {
        const element = buildElement([segmentWithFile]);

        const saved = await fetcher.update(element);

        sinon.assert.calledOnceWithMatch(put, path);
        sinon.assert.calledOnceWithExactly(uploadGenericFiles, element, 5, type, ...uploadArgs);
        sinon.assert.callOrder(put, uploadGenericFiles, fetchById);
        sinon.assert.calledOnceWithExactly(fetchById, 5);
        expect(saved).toBe(reloaded);
      });

      it('does not start the upload while the PUT is pending', async () => {
        let finishPut;
        put.callsFake(() => new Promise((resolve) => { finishPut = resolve; }));
        const updating = fetcher.update(buildElement([segmentWithFile]));
        await new Promise((resolve) => setTimeout(resolve, 0));

        sinon.assert.calledOnce(put);
        sinon.assert.notCalled(uploadGenericFiles);
        finishPut(saveResponse);
        await updating;
        sinon.assert.calledOnce(uploadGenericFiles);
      });

      [
        ['answers with an error', { error: 'Save failed' }],
        ['answers without the saved record', { error_type: 'ActiveRecord::RecordNotUnique' }],
        ['resolves undefined', undefined],
      ].forEach(([what, failed]) => {
        it(`does not upload the segment files when the PUT ${what}`, async () => {
          put.resolves(failed);
          const updating = fetcher.update(buildElement([segmentWithFile]));

          if (rejectsOnError) {
            await expect(updating).rejects.toThrow();
          } else {
            expect(await updating).toBe(fromResponse);
            sinon.assert.calledOnceWithExactly(fetcher[toElement], failed, 5);
          }
          sinon.assert.notCalled(uploadGenericFiles);
          sinon.assert.notCalled(fetchById);
        });
      });

      it('returns the element from the PUT response when no segment holds a file', async () => {
        const saved = await fetcher.update(buildElement([{ segment_klass_id: 1, files: [] }]));

        sinon.assert.notCalled(fetchById);
        sinon.assert.calledOnceWithExactly(fetcher[toElement], saveResponse, 5);
        expect(saved).toBe(fromResponse);
      });
    });

    describe('create', () => {
      it('reloads the created element after uploading its segment files', async () => {
        const element = buildElement([segmentWithFile]);

        const saved = await fetcher.create(element);

        sinon.assert.calledOnceWithExactly(uploadGenericFiles, element, 9, type, ...uploadArgs);
        sinon.assert.callOrder(post, uploadGenericFiles, fetchById);
        sinon.assert.calledOnceWithExactly(fetchById, 9);
        expect(saved).toBe(reloaded);
      });

      it('returns the element from the POST response when no segment holds a file', async () => {
        const saved = await fetcher.create(buildElement([]));

        sinon.assert.notCalled(fetchById);
        sinon.assert.calledOnceWithMatch(fetcher[toElement], { [responseKey]: { id: 9 } }, 9);
        expect(saved).toBe(fromResponse);
      });
    });
  });
});
