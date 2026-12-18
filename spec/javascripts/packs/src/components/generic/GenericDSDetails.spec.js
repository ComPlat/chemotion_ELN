import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { GenInterface, GenToolbar } from 'chem-generic-ui';
// Loaded first: importing the component before the root store hits a circular import.
import 'src/stores/mobx/RootStore';
import GenericDSDetails from 'src/components/generic/GenericDSDetails';
import UIStore from 'src/stores/alt/stores/UIStore';
import UserStore from 'src/stores/alt/stores/UserStore';

Enzyme.configure({ adapter: new Adapter() });

const render = (props = {}) => shallow(
  <GenericDSDetails
    genericDS={{ id: 3, properties: { layers: {} } }}
    klass={{ id: 1, label: 'NMR' }}
    onChange={() => {}}
    {...props}
  />
);

describe('GenericDSDetails', () => {
  beforeEach(() => {
    // Turns the user's generic dataset feature on: matrix bit 1 is the 'genericDataset' entry.
    sinon.stub(UIStore, 'getState').returns({ matrices: { genericDataset: 1 } });
    sinon.stub(UserStore, 'getState').returns({ currentUser: { matrix: 3 } });
  });

  afterEach(() => sinon.restore());

  it('makes the form and the toolbar read-only for a read-only dataset', () => {
    const wrapper = render({ readOnly: true });

    expect(wrapper.find(GenInterface).prop('editMode')).toBe(false);
    expect(wrapper.find(GenToolbar).prop('editMode')).toBe(false);
  });

  it('keeps the form and the toolbar of an editable dataset editable', () => {
    const wrapper = render();

    expect(wrapper.find(GenInterface).prop('editMode')).toBe(undefined);
    // The toolbar's own default for an unset editMode is true.
    expect(wrapper.find(GenToolbar).prop('editMode')).toBe(true);
  });
});
