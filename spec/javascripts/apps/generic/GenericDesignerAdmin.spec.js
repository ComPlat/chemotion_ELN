import React from 'react';
import expect from 'expect';
import { afterEach, describe, it } from 'mocha';
import Enzyme, { mount, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';
import { act } from 'react-dom/test-utils';
import { Constants, DesignerPage } from 'chem-generic-ui';

import GenericDesignerAdmin, { DesignerAdminView } from 'src/apps/generic/GenericDesignerAdmin';
import { GenericMenu, Unauthorized } from 'src/apps/generic/GenericUtils';
import { notification } from 'src/apps/generic/Utils';
import UsersFetcher from 'src/fetchers/UsersFetcher';

Enzyme.configure({ adapter: new Adapter() });

describe('DesignerAdminView', () => {
  it("shows a designer that family's Designer, under the Designer menu", () => {
    const user = { id: 7, name: 'D', generic_admin: { segments: true } };
    const view = shallow(<DesignerAdminView fnId="GenericSegments" currentUser={user} />);

    const designer = view.find(DesignerPage);
    expect(view.find(GenericMenu)).toHaveLength(1);
    expect(designer.prop('genericType')).toBe(Constants.GENERIC_TYPES.SEGMENT);
    expect(designer.prop('currentUser')).toBe(user);
    expect(designer.prop('fnNotify')).toBe(notification);
  });

  it('refuses a user without that family right', () => {
    const view = shallow(
      <DesignerAdminView fnId="GenericDatasets" currentUser={{ name: 'U', generic_admin: { elements: true } }} />
    );

    expect(view.find(Unauthorized)).toHaveLength(1);
    expect(view.find(DesignerPage)).toHaveLength(0);
  });
});

describe('GenericDesignerAdmin', () => {
  let wrapper;

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    sinon.restore();
  });

  it('loads the current user before deciding what to show', async () => {
    const user = { id: 7, name: 'U', generic_admin: {} };
    sinon.stub(UsersFetcher, 'fetchCurrentUser').resolves({ user });
    await act(async () => {
      wrapper = mount(<GenericDesignerAdmin fnId="GenericElements" />);
    });
    wrapper.update();

    expect(wrapper.find(DesignerAdminView).prop('currentUser')).toBe(user);
    expect(wrapper.find(Unauthorized)).toHaveLength(1);
  });
});
