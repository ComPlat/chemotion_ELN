import expect from 'expect';
import React from 'react';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import MofGenerator from 'src/components/mof/MofGenerator';
import Dropzone from 'src/components/common/Dropzone';
import MofFetcher from 'src/fetchers/MofFetcher';
import UIStore from 'src/stores/alt/stores/UIStore';
import Utils from 'src/utilities/Functions';

configure({ adapter: new Adapter() });
const originalFileReader = global.FileReader;

describe('MofGenerator request lifecycle', () => {
  let wrapper;
  let onResult;
  let reader;
  let fetchMof;
  let finish;

  beforeEach(() => {
    sinon.stub(UIStore, 'getState').returns({ hasMof: true });
    global.FileReader = sinon.stub().callsFake(() => {
      reader = { result: 'data_test', readAsText: () => reader.onload() };
      return reader;
    });
    fetchMof = sinon.stub(MofFetcher, 'analyze').returns(new Promise((resolve) => { finish = resolve; }));
    onResult = sinon.spy();
    wrapper = mount(<MofGenerator onResult={onResult} />);
  });

  afterEach(() => {
    if (wrapper?.exists()) wrapper.unmount();
    if (originalFileReader === undefined) delete global.FileReader;
    else global.FileReader = originalFileReader;
    sinon.restore();
  });

  const cifFile = { name: 'framework.cif' };
  const dropFile = (editor) => editor.find(Dropzone).prop('onDropAccepted')([cifFile]);

  it('downloads the selected CIF while conversion is still running and releases its URL on unmount', async () => {
    const createUrl = sinon.stub(URL, 'createObjectURL').returns('blob:framework');
    const revokeUrl = sinon.spy(URL, 'revokeObjectURL');
    const download = sinon.stub(Utils, 'downloadFile');
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.update();
    wrapper.find('button').filterWhere((button) => button.text().includes(cifFile.name)).simulate('click');

    sinon.assert.calledWith(createUrl, cifFile);
    sinon.assert.calledWith(download, { contents: 'blob:framework', name: cifFile.name });
    sinon.assert.notCalled(onResult);
    wrapper.unmount();
    sinon.assert.calledWith(revokeUrl, 'blob:framework');
    finish({ mofid: 'ignored after unmount' });
    await pending;
  });

  it('removes a CIF during conversion and ignores the late conversion result', async () => {
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.update();
    wrapper.find('button[aria-label="Remove CIF"]').simulate('click');
    finish({ mofid: 'removed identifier' });
    await pending;

    sinon.assert.calledOnce(onResult);
    sinon.assert.calledWith(onResult, { result: null, file: null, removeCif: true });
    wrapper.update();
    sinon.assert.match(wrapper.find('button[aria-label="Remove CIF"]').length, 0);
  });

  it('keeps an unsaved CIF downloadable when its panel is reopened', () => {
    const download = sinon.stub(Utils, 'downloadFile');
    sinon.stub(URL, 'createObjectURL').returns('blob:reopened');
    wrapper.unmount();
    const file = new File(['data_test'], cifFile.name);
    wrapper = mount(<MofGenerator initialFile={file} initialResult={{ filename: file.name }} />);
    wrapper.find('button').filterWhere((button) => button.text().includes(file.name)).simulate('click');

    sinon.assert.calledWith(download, { contents: 'blob:reopened', name: file.name });
    sinon.assert.notCalled(fetchMof);
  });

  it('persists a completed analysis with its filename and the dropped file', async () => {
    const pending = dropFile(wrapper);
    await Promise.resolve();
    finish({ mofid: 'generated identifier' });
    await pending;
    sinon.assert.calledWith(onResult, {
      result: { mofid: 'generated identifier', filename: 'framework.cif' },
      file: cifFile,
    });
  });

  it('ignores a conversion that finishes after the panel unmounts', async () => {
    const pending = dropFile(wrapper);
    await Promise.resolve();
    sinon.assert.calledOnce(fetchMof);
    wrapper.unmount();
    finish({ mofid: 'stale identifier' });
    await pending;
    sinon.assert.notCalled(onResult);
  });

  it('does not start a conversion if the panel unmounts while the file is being read', async () => {
    global.FileReader.callsFake(() => {
      reader = { result: 'data_test', readAsText: () => {} };
      return reader;
    });
    const pending = dropFile(wrapper);
    wrapper.unmount();
    reader.onload();
    await pending;
    sinon.assert.notCalled(fetchMof);
    sinon.assert.notCalled(onResult);
  });

  it('ignores the previous sample conversion after switching to a different sample', async () => {
    const panel = (sampleId) => (
      <div><MofGenerator key={sampleId} onResult={onResult} /></div>
    );
    wrapper.unmount();
    wrapper = mount(panel('first'));
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.setProps({ children: <MofGenerator key="second" onResult={onResult} /> });
    finish({ mofid: 'first sample identifier' });
    await pending;
    sinon.assert.notCalled(onResult);
  });

  it('shows the stored CIF again after a failed analysis, so Remove does not target the failed file', async () => {
    wrapper.unmount();
    const stored = <button type="button">stored.cif</button>;
    wrapper = mount(<MofGenerator onResult={onResult} initialResult={{ mofid: 'saved', filename: 'stored.cif' }} storedCif={stored} />);
    const pending = dropFile(wrapper);
    finish({ error: 'Failed to analyze CIF' });
    await pending;
    wrapper.update();

    expect(wrapper.text()).toContain('stored.cif');
    expect(wrapper.text()).not.toContain(cifFile.name);
    expect(wrapper.text()).toContain('Failed to analyze CIF');
    sinon.assert.notCalled(onResult);
  });

  it('starts only one analysis when two drops arrive before the handler updates', async () => {
    const onDrop = wrapper.find(Dropzone).prop('onDropAccepted');
    const pending = onDrop([{ name: 'first.cif' }]);
    await onDrop([{ name: 'second.cif' }]);
    sinon.assert.calledOnce(fetchMof);
    finish({ mofid: 'first sample identifier' });
    await pending;
    sinon.assert.calledOnce(onResult);
  });
});
