import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { ReactFlowProvider } from 'reactflow';
import { Dropdown } from 'react-bootstrap';
import ElementGraphExportButton from 'src/apps/mydb/elements/details/elementGraph/ElementGraphExportButton';
import * as graphExport from 'src/apps/mydb/elements/details/elementGraph/elementGraphExport';

configure({ adapter: new Adapter() });

describe('ElementGraphExportButton', () => {
  let stub;
  beforeEach(() => { stub = sinon.stub(graphExport, 'exportGraph').resolves(); });
  afterEach(() => { stub.restore(); });

  const render = () => mount(
    <ReactFlowProvider><ElementGraphExportButton fileLabel="MS-1" /></ReactFlowProvider>
  );

  it('renders three export items', () => {
    const wrapper = render();
    wrapper.find('button').simulate('click');
    expect(wrapper.find(Dropdown.Item)).toHaveLength(3);
    expect(wrapper.find('i.fa-download')).toHaveLength(1);
  });

  it('calls exportGraph with the chosen format', async () => {
    const wrapper = render();
    wrapper.find(Dropdown).prop('onSelect')('svg');
    await Promise.resolve();
    expect(stub.calledOnce).toBe(true);
    expect(stub.firstCall.args[2]).toEqual('svg');
    expect(stub.firstCall.args[3]).toEqual('element-graph-MS-1.svg');
  });
});
