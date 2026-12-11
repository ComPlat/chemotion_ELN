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
import Sample from 'src/models/Sample';
import { attachMofCif, pendingMofCif, savedMofCif } from 'src/components/mof/mofUtils';

configure({ adapter: new Adapter() });
const originalFileReader = global.FileReader;

describe('MofGenerator request lifecycle', () => {
  let wrapper;
  let onResult;
  let onDetailsChange;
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
    onDetailsChange = sinon.spy();
    wrapper = mount(<MofGenerator onResult={onResult} onDetailsChange={onDetailsChange} />);
  });

  afterEach(() => {
    if (wrapper?.exists()) wrapper.unmount();
    if (originalFileReader === undefined) delete global.FileReader;
    else global.FileReader = originalFileReader;
    sinon.restore();
  });

  const cifFile = { name: 'framework.cif' };
  const dropFile = (editor) => editor.find(Dropzone).prop('onDropAccepted')([cifFile]);

  it('allows uploading a CIF to a real sample copy whose source attachment was not copied', async () => {
    const source = Sample.buildEmpty(0);
    source.sample_type = 'MOF';
    source.sample_details = { mof: {
      filename: 'original.cif', mofid: 'original identifier', mofkey: 'original key',
      fragments: [{ smiles: 'C' }], surface_coated: true, substrate: 'Glass',
    } };
    attachMofCif(source, new File(['original'], 'original.cif'));
    const attachment = pendingMofCif(source, 'original.cif');
    attachment.is_new = false;
    attachment.id = 7;
    const original = JSON.parse(JSON.stringify(source.serialize()));
    const copy = source.buildCopy();
    expect(copy.sample_details.mof.filename).toBe('original.cif');
    expect(pendingMofCif(copy, 'original.cif')).toBeUndefined();
    expect(savedMofCif(copy, 'original.cif')).toBeUndefined();
    wrapper.setProps({ initialResult: copy.sample_details.mof });

    expect(wrapper.find(Dropzone).exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(false);
    sinon.assert.notCalled(onResult);
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.update();
    expect(wrapper.find('[role="status"]').text()).toBe('Analyzing CIF');
    finish({ mofid: 'new identifier', mofkey: 'new key' });
    await pending;
    wrapper.update();

    expect(wrapper.find(Dropzone).exists()).toBe(false);
    expect(wrapper.text()).toContain(cifFile.name);
    sinon.assert.calledOnceWithExactly(onResult, {
      result: { mofid: 'new identifier', mofkey: 'new key', filename: cifFile.name }, file: cifFile,
    });
    expect(JSON.parse(JSON.stringify(source.serialize()))).toEqual(original);
    expect(savedMofCif(source, 'original.cif')).toBe(attachment);
  });

  [false, true].forEach((cancel) => {
    const outcome = cancel ? 'cancelled' : 'failed';
    it(`retains MOF details and upload access after ${outcome} analysis without an attachment`, async () => {
      const originalResult = { filename: 'missing.cif', mofid: 'original identifier', mofkey: 'original key' };
      wrapper.setProps({ initialResult: originalResult });
      const pending = dropFile(wrapper);
      await Promise.resolve();
      wrapper.update();
      if (cancel) wrapper.find('button[aria-label="Cancel CIF analysis"]').simulate('click');
      finish(cancel ? { mofid: 'ignored identifier' } : { error: 'Analysis failed' });
      await pending;
      wrapper.update();

      expect(wrapper.find(Dropzone).exists()).toBe(true);
      expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(false);
      expect(wrapper.prop('initialResult')).toEqual(originalResult);
      sinon.assert.notCalled(onResult);
      sinon.assert.notCalled(onDetailsChange);
    });
  });

  it('does not allow uploading a missing CIF on a read-only sample', () => {
    wrapper.setProps({
      disabled: true, initialResult: { filename: 'missing.cif', mofid: 'original identifier' },
    });

    expect(wrapper.find(Dropzone).exists()).toBe(false);
    expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(false);
    sinon.assert.notCalled(fetchMof);
    sinon.assert.notCalled(onResult);
  });

  it('hides CCDC fields during analysis and shows three columns when analysis completes', async () => {
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.update();
    expect(wrapper.find('input#mof-ccdc-no').exists()).toBe(false);
    expect(wrapper.find('input#mof-ccdc-link').exists()).toBe(false);
    expect(wrapper.find('[aria-label="CIF file"] .col-md-12').length).toBe(1);
    expect(wrapper.find('[role="status"]').text()).toBe('Analyzing CIF');
    expect(wrapper.find('button[aria-label="Cancel CIF analysis"]').exists()).toBe(true);
    sinon.assert.notCalled(onDetailsChange);

    finish({ mofid: 'identifier', ccdc_number: 'CCDC 755080' });
    await pending;
    wrapper.update();

    expect(wrapper.find('[aria-label="CIF file"] .col-md-4').length).toBe(3);
    expect(wrapper.find('[aria-label="CIF file"] .col-12').length).toBe(3);
    expect(wrapper.find('input#mof-ccdc-no').prop('value')).toBe('CCDC 755080');
    expect(wrapper.find('input#mof-ccdc-no').prop('disabled')).toBe(false);
    const link = 'https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:755080';
    expect(wrapper.find('input#mof-ccdc-link').prop('value')).toBe(link);
    expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('href')).toBe(link);
    expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('target')).toBe('_blank');
  });

  it('updates the generated CCDC link when its reference number is edited', () => {
    wrapper.setProps({
      initialResult: { filename: 'stored.cif', ccdc_no: '755080' },
      storedCif: <button type="button">stored.cif</button>,
    });
    wrapper.find('input#mof-ccdc-no').simulate('change', { target: { value: '1234567' } });
    expect(wrapper.find('input#mof-ccdc-link').prop('value'))
      .toBe('https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:1234567');
    sinon.assert.calledOnceWithExactly(onDetailsChange, { ccdc_no: '1234567' });
    sinon.assert.notCalled(onResult);
    sinon.assert.notCalled(fetchMof);
  });

  it('keeps an edited CCDC link when the reference changes and allows clearing the link', () => {
    wrapper.setProps({
      initialResult: { filename: 'stored.cif', ccdc_no: '755080' },
      storedCif: <button type="button">stored.cif</button>,
    });
    const customLink = 'https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:1234567';
    wrapper.find('input#mof-ccdc-link').simulate('change', { target: { value: customLink } });
    wrapper.find('input#mof-ccdc-no').simulate('change', { target: { value: '7654321' } });
    expect(wrapper.find('input#mof-ccdc-link').prop('value')).toBe(customLink);
    sinon.assert.calledWith(onDetailsChange, { ccdc_link: customLink });
    wrapper.find('input#mof-ccdc-link').simulate('change', { target: { value: '' } });
    expect(wrapper.find('input#mof-ccdc-link').prop('value')).toBe('');
    expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('href')).toBe(undefined);
    expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('aria-disabled')).toBe(true);
  });

  it('disables Open for incomplete URLs and executable URL schemes', () => {
    wrapper.setProps({
      initialResult: { filename: 'stored.cif' },
      storedCif: <button type="button">stored.cif</button>,
    });
    ['https://', 'javascript:alert(1)', 'data:text/html,test'].forEach((value) => {
      wrapper.find('input#mof-ccdc-link').simulate('change', { target: { value } });
      expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('href')).toBe(undefined);
      expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('aria-disabled')).toBe(true);
    });
  });

  it('downloads the selected CIF while conversion is still running and releases its URL on unmount', async () => {
    const createUrl = sinon.stub(URL, 'createObjectURL').returns('blob:framework');
    const revokeUrl = sinon.spy(URL, 'revokeObjectURL');
    const download = sinon.stub(Utils, 'downloadFile');
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.update();
    expect(wrapper.find(Dropzone).length).toBe(0);
    expect(wrapper.find('[role="status"]').text()).toBe('Analyzing CIF');
    expect(wrapper.text()).not.toContain('Upload a CIF to generate a MOFid and MOFkey.');
    const fileButton = wrapper.find('button').filterWhere((button) => button.text().includes(cifFile.name));
    const cancelButton = wrapper.find('button[aria-label="Cancel CIF analysis"]');
    expect(fileButton.getDOMNode().parentElement.nextElementSibling).toBe(cancelButton.getDOMNode());
    fileButton.simulate('click');

    sinon.assert.calledWith(createUrl, cifFile);
    sinon.assert.calledWith(download, { contents: 'blob:framework', name: cifFile.name });
    sinon.assert.notCalled(onResult);
    wrapper.unmount();
    sinon.assert.calledWith(revokeUrl, 'blob:framework');
    finish({ mofid: 'ignored after unmount' });
    await pending;
  });

  it('cancels the first analysis without removing sample data and ignores its late result', async () => {
    const pending = dropFile(wrapper);
    await Promise.resolve();
    wrapper.update();
    wrapper.find('button[aria-label="Cancel CIF analysis"]').simulate('click');
    finish({ mofid: 'removed identifier' });
    await pending;

    sinon.assert.notCalled(onResult);
    wrapper.update();
    sinon.assert.match(wrapper.find('button[aria-label="Remove CIF"]').length, 0);
    expect(wrapper.find(Dropzone).length).toBe(1);
    expect(wrapper.find('[aria-label="CIF file"]').exists()).toBe(false);
    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    expect(wrapper.find('input#mof-ccdc-no').exists()).toBe(false);
    expect(wrapper.find('input#mof-ccdc-link').exists()).toBe(false);
  });

  [false, true].forEach((unsaved) => {
    it(`restores the ${unsaved ? 'unsaved' : 'saved'} CIF and MOF details after cancelling re-analysis`, async () => {
      const onDrop = wrapper.find(Dropzone).prop('onDropAccepted');
      const originalFile = unsaved ? new File(['original'], 'original.cif') : null;
      const originalResult = {
        filename: 'original.cif', mofid: 'original identifier', mofkey: 'original key',
        fragments: [{ smiles: 'C', iupac: 'Methane', inchikey: 'original fragment key' }],
        surface_coated: true, substrate: 'Glass', ccdc_no: '123456',
      };
      wrapper.setProps({
        initialResult: originalResult,
        initialFile: originalFile,
        storedCif: unsaved ? null : <button type="button">original.cif</button>,
      });
      const pending = onDrop([cifFile]);
      await Promise.resolve();
      wrapper.update();
      expect(wrapper.text()).toContain(cifFile.name);
      const cancel = wrapper.find('button[aria-label="Cancel CIF analysis"]');
      expect(cancel.prop('title')).toBe('Cancel analysis');
      cancel.simulate('click');
      wrapper.update();

      expect(wrapper.find('[role="status"]').exists()).toBe(false);
      expect(wrapper.text()).toContain('original.cif');
      expect(wrapper.text()).not.toContain(cifFile.name);
      expect(wrapper.find('input#mof-ccdc-no').prop('value')).toBe('123456');
      expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(true);
      sinon.assert.notCalled(onResult);
      sinon.assert.notCalled(onDetailsChange);

      finish({ mofid: 'cancelled replacement identifier', ccdc_no: '999999' });
      await pending;
      wrapper.update();
      expect(wrapper.find('input#mof-ccdc-no').prop('value')).toBe('123456');
      sinon.assert.notCalled(onResult);
    });
  });

  it('does not send the CIF for analysis if cancelled while reading the file', async () => {
    global.FileReader.callsFake(() => {
      reader = { result: 'data_test', readAsText: () => {} };
      return reader;
    });
    const pending = dropFile(wrapper);
    wrapper.update();
    wrapper.find('button[aria-label="Cancel CIF analysis"]').simulate('click');
    reader.onload();
    await pending;
    wrapper.update();
    expect(wrapper.find(Dropzone).exists()).toBe(true);
    sinon.assert.notCalled(fetchMof);
    sinon.assert.notCalled(onResult);
  });

  it('ignores a cancelled response while a newer analysis is running', async () => {
    fetchMof.onSecondCall().callsFake(() => new Promise((resolve) => { finish = resolve; }));
    const pending = dropFile(wrapper);
    await Promise.resolve();
    const finishCancelled = finish;
    wrapper.update();
    wrapper.find('button[aria-label="Cancel CIF analysis"]').simulate('click');
    wrapper.update();
    const next = dropFile(wrapper);
    await Promise.resolve();
    const finishNext = finish;
    finishCancelled({ mofid: 'cancelled identifier' });
    await pending;
    wrapper.update();
    expect(wrapper.find('[role="status"]').exists()).toBe(true);
    sinon.assert.notCalled(onResult);
    finishNext({ mofid: 'new identifier' });
    await next;
    sinon.assert.calledOnceWithExactly(onResult, {
      result: { mofid: 'new identifier', filename: cifFile.name }, file: cifFile,
    });
  });

  it('keeps an unsaved CIF downloadable when its panel is reopened', () => {
    const download = sinon.stub(Utils, 'downloadFile');
    sinon.stub(URL, 'createObjectURL').returns('blob:reopened');
    wrapper.unmount();
    const file = new File(['data_test'], cifFile.name);
    wrapper = mount(<MofGenerator initialFile={file} initialResult={{ filename: file.name }} />);
    expect(wrapper.find(Dropzone).length).toBe(0);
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
    wrapper.update();
    expect(wrapper.find(Dropzone).length).toBe(0);
    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Analysis complete');
    expect(wrapper.text()).not.toContain('Review the MOF configuration below.');
    expect(wrapper.find('button[aria-label="Cancel CIF analysis"]').exists()).toBe(false);
    expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(true);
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
    wrapper.update();
    expect(wrapper.find('[role="status"]').text()).toContain('Analyzing CIF');
    expect(wrapper.find(Dropzone).exists()).toBe(false);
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

  it('hides the upload field for a saved CIF and shows it again when the CIF is removed', () => {
    wrapper.unmount();
    const stored = <button type="button">stored.cif</button>;
    wrapper = mount(<MofGenerator
      onResult={onResult}
      initialResult={{ mofid: 'saved', filename: 'stored.cif' }}
      storedCif={stored}
    />);
    expect(wrapper.find(Dropzone).length).toBe(0);
    expect(wrapper.text()).toContain('stored.cif');
    const fileButton = wrapper.find('button').filterWhere((button) => button.text() === 'stored.cif');
    const removeButton = wrapper.find('button[aria-label="Remove CIF"]');
    expect(fileButton.getDOMNode().parentElement.nextElementSibling).toBe(removeButton.getDOMNode());

    wrapper.find('button[aria-label="Remove CIF"]').simulate('click');
    wrapper.setProps({ initialResult: null, storedCif: null });

    expect(wrapper.find(Dropzone).length).toBe(1);
    expect(wrapper.text()).toContain('Upload a CIF to generate a MOFid and MOFkey.');
    expect(wrapper.text()).not.toContain('stored.cif');
    sinon.assert.calledWith(onResult, { result: null, file: null, removeCif: true });
    sinon.assert.notCalled(fetchMof);
  });

  it('restores the upload field after a failed analysis', async () => {
    const pending = dropFile(wrapper);
    finish({ error: 'Failed to analyze CIF' });
    await pending;
    wrapper.update();

    expect(wrapper.find(Dropzone).length).toBe(1);
    expect(wrapper.text()).not.toContain(cifFile.name);
    expect(wrapper.text()).toContain('Failed to analyze CIF');
    expect(wrapper.find('[aria-label="CIF file"]').exists()).toBe(false);
    sinon.assert.notCalled(onResult);
  });

  it('keeps the upload field available for manually entered MOF data without a CIF', () => {
    wrapper.setProps({ initialResult: { mofid: 'manual identifier' } });
    expect(wrapper.find(Dropzone).length).toBe(1);
    expect(wrapper.find('input#mof-ccdc-no').exists()).toBe(false);
    expect(wrapper.find('[aria-label="CIF file"]').exists()).toBe(false);
    expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(false);
  });

  it('shows a stored CIF even when its MOF data has no filename', () => {
    wrapper.unmount();
    wrapper = mount(<MofGenerator
      initialResult={{ mofid: 'saved' }}
      storedCif={<button type="button">stored.cif</button>}
    />);

    expect(wrapper.find('[aria-label="CIF file"]').text()).toContain('stored.cif');
    expect(wrapper.find(Dropzone).exists()).toBe(false);
    sinon.assert.notCalled(fetchMof);
  });

  it('keeps the saved download available without a remove button for a read-only sample', () => {
    wrapper.unmount();
    wrapper = mount(<MofGenerator
      disabled
      initialResult={{ mofid: 'saved', filename: 'stored.cif', ccdc_no: '755080' }}
      storedCif={<button type="button">stored.cif</button>}
    />);

    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('stored.cif');
    expect(wrapper.find('button[aria-label="Remove CIF"]').exists()).toBe(false);
    expect(wrapper.find('button[aria-label="Cancel CIF analysis"]').exists()).toBe(false);
    expect(wrapper.find(Dropzone).exists()).toBe(false);
    expect(wrapper.find('input#mof-ccdc-no').prop('disabled')).toBe(true);
    expect(wrapper.find('input#mof-ccdc-link').prop('disabled')).toBe(true);
    expect(wrapper.find('a[aria-label="Open CCDC record"]').prop('href'))
      .toBe('https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:755080');
    sinon.assert.notCalled(fetchMof);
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
