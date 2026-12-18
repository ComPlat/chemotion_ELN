import React from 'react';
import expect from 'expect';
import {
  afterEach, beforeEach, describe, it,
} from 'mocha';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';
import { MyLabIMotion } from 'chem-generic-ui';

import MyLabimotion from 'src/apps/myLabimotion/MyLabimotion';
import UserCounter from 'src/apps/userCounter/UserCounter';
import { notification } from 'src/apps/generic/Utils';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import UIStore from 'src/stores/alt/stores/UIStore';
import UserStore from 'src/stores/alt/stores/UserStore';

Enzyme.configure({ adapter: new Adapter() });

describe('MyLabimotion', () => {
  const currentUser = { id: 7, generic_admin: { elements: true } };
  const flags = { segment: true };
  let closeSettings;
  let page;

  beforeEach(() => {
    sinon.stub(UserStore, 'getState').returns({ currentUser });
    sinon.stub(UIStore, 'getState').returns({ labimotionAi: flags });
    sinon.stub(LoadingActions, 'start');
    sinon.stub(LoadingActions, 'stop');
    closeSettings = sinon.spy();
    page = shallow(<MyLabimotion closeSettings={closeSettings} />);
  });

  afterEach(() => sinon.restore());

  it("shows chem-generic-ui's page with the ELN's user, AI flags and notifications", () => {
    expect(page.is(MyLabIMotion)).toBe(true);
    expect(page.prop('currentUser')).toBe(currentUser);
    expect(page.prop('aiFeatures')).toBe(flags);
    expect(page.prop('fnNotify')).toBe(notification);
  });

  it('opens on the first page without a link', () => {
    expect(page.prop('initialPage')).toBeNull();
    expect(page.prop('fineTune')).toBeNull();
  });

  it('opens on the page and template a link names', () => {
    const linked = shallow(<MyLabimotion closeSettings={closeSettings} initialPage="designer-elements" fineTune="u-1" />);
    expect(linked.prop('initialPage')).toBe('designer-elements');
    expect(linked.prop('fineTune')).toBe('u-1');
  });

  it('goes back to MyDB from its MyDB button', () => {
    expect(page.prop('homeLabel')).toBe('MyDB');
    expect(page.prop('homeTitle')).toBe('Back to MyDB');
    page.prop('onClose')();
    expect(closeSettings.calledOnce).toBe(true);
  });

  it("puts the user menu at the end of the page's header", () => {
    const menu = <div>Paggy</div>;
    const withMenu = shallow(<MyLabimotion closeSettings={closeSettings} userMenu={menu} />);
    expect(withMenu.prop('headerEnd')).toBe(menu);
    expect(page.prop('headerEnd')).toBeNull();
  });

  it('adds the Element Counter to the Elements group', () => {
    const [counter] = page.prop('extraPages');
    expect(counter).toMatchObject({ group: 'Elements', key: 'element-counter', title: 'Element Counter' });
    expect(counter.render().type).toBe(UserCounter);
  });

  it('shows the ELN loading overlay while a Designer request runs', () => {
    page.prop('fnLoading')(true);
    expect(LoadingActions.start.calledOnce).toBe(true);
    page.prop('fnLoading')(false);
    expect(LoadingActions.stop.calledOnce).toBe(true);
  });
});
