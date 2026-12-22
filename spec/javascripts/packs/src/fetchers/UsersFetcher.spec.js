import expect from 'expect';
import sinon from 'sinon';
import UsersFetcher from 'src/fetchers/UsersFetcher';

describe('UsersFetcher.updateUserKetcherOptions', () => {
  let fetchStub;

  beforeEach(() => { fetchStub = sinon.stub(global, 'fetch'); });
  afterEach(() => { fetchStub.restore(); });

  // The endpoint declares `requires :data`; a bare settings object is refused with 400.
  it('sends the settings wrapped in data', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ status: true }), { status: 200 }));
    const settings = { rotationStep: 15, atomColoring: true };

    await UsersFetcher.updateUserKetcherOptions(JSON.stringify(settings));

    const [url, options] = fetchStub.firstCall.args;
    expect(url).toEqual('/api/v1/profiles/editors/ketcher-options');
    expect(options.method).toEqual('PUT');
    expect(JSON.parse(options.body)).toEqual({ data: settings });
  });

  ['not json', 'null', '[1,2]', '"text"'].forEach((value) => {
    it(`sends nothing for ${value}`, async () => {
      expect(await UsersFetcher.updateUserKetcherOptions(value)).toBeNull();
      expect(fetchStub.called).toBe(false);
    });
  });
});

describe('UsersFetcher.fetchNoVNCDevices', () => {
  let fetchStub;

  beforeEach(() => { fetchStub = sinon.stub(global, 'fetch'); });
  afterEach(() => { fetchStub.restore(); });

  it('resolves the devices of the answer', async () => {
    const devices = [{ id: 3, name: 'NMR', target: 'ws://host/websockify' }];
    fetchStub.resolves(new Response(JSON.stringify({ devices }), { status: 200 }));

    expect(await UsersFetcher.fetchNoVNCDevices(3)).toEqual(devices);
    expect(fetchStub.firstCall.args[0]).toEqual('/api/v1/devices/novnc?id=3');
  });

  it('resolves an empty list when the proxy answers with an HTML error page', async () => {
    fetchStub.resolves(new Response('<html>502 Bad Gateway</html>', { status: 502 }));

    expect(await UsersFetcher.fetchNoVNCDevices(3)).toEqual([]);
  });

  it('resolves an empty list when the answer has no devices', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ error: 'not found' }), { status: 404 }));

    expect(await UsersFetcher.fetchNoVNCDevices(3)).toEqual([]);
  });
});
