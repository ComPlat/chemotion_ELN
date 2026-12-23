import React from 'react';
import { Form } from 'react-bootstrap';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import AppModal from 'src/components/common/AppModal';
import RenameCollectionModal from 'src/apps/mydb/collections/RenameCollectionModal';
import CollectionsFetcher from 'src/fetchers/CollectionsFetcher';

configure({ adapter: new Adapter() });

const collection = { id: 1, label: 'Old name' };

describe('RenameCollectionModal', () => {
  let updateStub;

  beforeEach(() => {
    updateStub = sinon.stub(CollectionsFetcher, 'updateCollection');
  });

  afterEach(() => {
    updateStub.restore();
  });

  const typeLabel = (wrapper, value) => {
    wrapper.find(Form.Control).simulate('change', { target: { value } });
  };

  it('prefills the current label and disables Rename until it changes', () => {
    const wrapper = shallow(<RenameCollectionModal collection={collection} onHide={() => {}} />);

    expect(wrapper.find(Form.Control).prop('value')).toBe('Old name');
    expect(wrapper.find(AppModal).prop('primaryActionDisabled')).toBe(true);

    typeLabel(wrapper, 'New name');
    expect(wrapper.find(AppModal).prop('primaryActionDisabled')).toBe(false);
  });

  it('keeps Rename disabled for a blank label', () => {
    const wrapper = shallow(<RenameCollectionModal collection={collection} onHide={() => {}} />);

    typeLabel(wrapper, '   ');
    expect(wrapper.find(AppModal).prop('primaryActionDisabled')).toBe(true);
  });

  it('renames with the trimmed label and closes on success', async () => {
    updateStub.resolves({ id: 1, label: 'New name' });
    const onHide = sinon.spy();
    const wrapper = shallow(<RenameCollectionModal collection={collection} onHide={onHide} />);

    typeLabel(wrapper, '  New name ');
    await wrapper.find(AppModal).prop('onPrimaryAction')();

    expect(updateStub.calledOnceWithExactly(1, { label: 'New name' })).toBe(true);
    expect(onHide.calledOnce).toBe(true);
  });

  it('stays open when the rename fails', async () => {
    updateStub.resolves(undefined);
    const onHide = sinon.spy();
    const wrapper = shallow(<RenameCollectionModal collection={collection} onHide={onHide} />);

    typeLabel(wrapper, 'New name');
    await wrapper.find(AppModal).prop('onPrimaryAction')();

    expect(onHide.called).toBe(false);
    expect(wrapper.find(AppModal).prop('dismissDisabled')).toBe(false);
  });

  it('blocks dismissal while the rename request is pending', async () => {
    let finish;
    updateStub.returns(new Promise((resolve) => { finish = resolve; }));
    const onHide = sinon.spy();
    const wrapper = shallow(<RenameCollectionModal collection={collection} onHide={onHide} />);
    typeLabel(wrapper, 'New name');
    const save = wrapper.find(AppModal).prop('onPrimaryAction')();

    const dialog = wrapper.find(AppModal).dive();
    expect(dialog.prop('onHide')).toBeUndefined(); // Escape and backdrop
    expect(dialog.find('button.btn-close').prop('disabled')).toBe(true);
    expect(dialog.find('Button').filterWhere((b) => b.text() === 'Cancel').prop('disabled')).toBe(true);

    finish({ id: 1, label: 'New name' });
    await save;
    expect(onHide.calledOnce).toBe(true);
  });
});
