import expect from 'expect';
import sinon from 'sinon';
import 'src/stores/mobx/RootStore';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import AnnotationsFetcher from 'src/fetchers/AnnotationsFetcher';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';
import ComponentsFetcher from 'src/fetchers/ComponentsFetcher';

describe('SamplesFetcher confirmed update', () => {
  const sample = { id: 42, container: {}, serialize: () => ({ id: 42, name: 'Edited' }) };
  let fetch;

  beforeEach(() => {
    sinon.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    sinon.stub(GenericElsFetcher, 'uploadGenericFiles').resolves();
    sinon.stub(AnnotationsFetcher, 'updateAnnotationsInContainer').resolves();
    fetch = sinon.stub(global, 'fetch');
  });
  afterEach(() => sinon.restore());

  [false, true].forEach((confirmSave) => {
    it(`returns the saved sample with confirmation ${confirmSave ? 'enabled' : 'disabled'}`, async () => {
      fetch.resolves(new Response(JSON.stringify({ sample: { id: 42, name: 'Saved' } })));
      const saved = await SamplesFetcher.update(sample, { confirmSave });
      expect(saved.id).toBe(42);
      expect(saved.name).toBe('Saved');
      expect(fetch.firstCall.args[0]).toBe('/api/v1/samples/42');
      expect(JSON.parse(fetch.firstCall.args[1].body).name).toBe('Edited');
    });
  });

  [
    { status: 500, body: { sample: { id: 42 } } },
    { status: 422, body: { error: 'Validation failed' } },
    { status: 200, body: { error: 'Save refused' } },
    { status: 200, body: {} },
    { status: 200, body: { sample: { id: 99 } } },
  ].forEach(({ status, body }) => {
    it(`rejects HTTP ${status} with ${JSON.stringify(body)}`, async () => {
      fetch.resolves(new Response(JSON.stringify(body), { status }));
      await expect(SamplesFetcher.update(sample, { confirmSave: true })).rejects.toThrow();
    });
  });

  it('rejects a network failure instead of swallowing it', async () => {
    fetch.rejects(new Error('Offline'));
    await expect(SamplesFetcher.update(sample, { confirmSave: true })).rejects.toThrow('Offline');
  });

  it('rejects an unreadable response', async () => {
    fetch.resolves(new Response('invalid JSON'));
    await expect(SamplesFetcher.update(sample, { confirmSave: true })).rejects.toThrow();
  });
});

describe('confirmed mixture component saving', () => {
  const sample = { id: 42 };
  const components = [{ serializeComponent: () => ({ id: 1 }) }];
  let fetch;
  beforeEach(() => { fetch = sinon.stub(global, 'fetch'); });
  afterEach(() => sinon.restore());

  it('accepts a confirmed component list', async () => {
    fetch.resolves(new Response('[{"id":1}]'));
    const saved = await ComponentsFetcher.saveOrUpdateComponents(sample, components, { confirmSave: true });
    expect(saved).toEqual([{ id: 1 }]);
  });

  it('rejects a network failure', async () => {
    fetch.rejects(new Error('Offline'));
    await expect(ComponentsFetcher.saveOrUpdateComponents(sample, components, { confirmSave: true })).rejects.toThrow('Offline');
  });

  it('rejects a failed HTTP status', async () => {
    fetch.resolves(new Response('[]', { status: 500 }));
    await expect(ComponentsFetcher.saveOrUpdateComponents(sample, components, { confirmSave: true })).rejects.toThrow();
  });

  it('rejects a success status without a component list', async () => {
    fetch.resolves(new Response('{}'));
    await expect(ComponentsFetcher.saveOrUpdateComponents(sample, components, { confirmSave: true })).rejects.toThrow();
  });
});
