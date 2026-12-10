import React from 'react';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import OlsTerms from 'src/apps/admin/OlsTerms';

configure({ adapter: new Adapter() });

describe('OlsTerms saving term visibility', () => {
  const pendingChanges = {
    selectName: 'bao',
    enableIds: [],
    disableIds: ['BAO:0002753 | assay method component'],
  };
  let wrapper;
  let fetchStub;
  let alertStub;
  let refreshStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
    alertStub = sinon.stub(global, 'alert');
    wrapper = shallow(<OlsTerms />);
    wrapper.setState(pendingChanges);
    refreshStub = sinon.stub(wrapper.instance(), 'initialOls');
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
  });

  it('shows the import-first error and retains pending changes without reloading the bundled tree', async () => {
    const message = 'Import the BAO ontology before changing term visibility.';
    fetchStub.resolves(new Response(JSON.stringify({ error: message }), { status: 422 }));

    await wrapper.instance().handleSaveBtn();

    sinon.assert.calledOnceWithExactly(alertStub, message);
    sinon.assert.notCalled(refreshStub);
    expect(wrapper.state('disableIds')).toEqual(pendingChanges.disableIds);
  });

  it('clears pending changes and reloads the tree after a successful update', async () => {
    fetchStub.resolves(new Response(null, { status: 204 }));

    await wrapper.instance().handleSaveBtn();

    sinon.assert.calledOnceWithExactly(alertStub, 'Updated successfully!');
    sinon.assert.calledOnceWithExactly(refreshStub, 'bao');
    expect(wrapper.state('enableIds')).toEqual([]);
    expect(wrapper.state('disableIds')).toEqual([]);
  });
});
