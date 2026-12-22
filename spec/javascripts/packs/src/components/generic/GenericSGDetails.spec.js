import React from 'react';
import expect from 'expect';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { GenInterface, GenToolbar } from 'chem-generic-ui';
// Loaded first: importing the component before the root store hits a circular import.
import 'src/stores/mobx/RootStore';
import GenericSGDetails from 'src/components/generic/GenericSGDetails';

Enzyme.configure({ adapter: new Adapter() });

const segment = { id: 7, segment_klass_id: 1, properties: { layers: {} } };
const klass = { id: 1, label: 'TEM', properties_release: { layers: {} } };

const render = (props = {}) => shallow(
  <GenericSGDetails uiCtrl segment={segment} klass={klass} onChange={() => {}} {...props} />
);

describe('GenericSGDetails', () => {
  it('makes the form and the toolbar read-only for a read-only host', () => {
    const wrapper = render({ readOnly: true });

    expect(wrapper.find(GenInterface).prop('editMode')).toBe(false);
    expect(wrapper.find(GenToolbar).prop('editMode')).toBe(false);
    expect(wrapper.find(GenToolbar).prop('fnRetrieve')).not.toBe(wrapper.instance().handleRetrieveRevision);
  });

  it('keeps the form and the toolbar of an editable host editable', () => {
    const wrapper = render();

    expect(wrapper.find(GenInterface).prop('editMode')).toBe(undefined);
    // The toolbar's own default for an unset editMode is true.
    expect(wrapper.find(GenToolbar).prop('editMode')).toBe(true);
    expect(wrapper.find(GenToolbar).prop('fnRetrieve')).toBe(wrapper.instance().handleRetrieveRevision);
  });
});
