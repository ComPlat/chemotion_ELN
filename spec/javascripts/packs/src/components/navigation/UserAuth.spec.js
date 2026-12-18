import React from 'react';
import expect from 'expect';
import {
  afterEach, beforeEach, describe, it,
} from 'mocha';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';

import AccountProfile from 'src/apps/userSettings/AccountProfile';
import UserAuth from 'src/components/navigation/UserAuth';
import MyLabimotion from 'src/apps/myLabimotion/MyLabimotion';
import UserActions from 'src/stores/alt/actions/UserActions';
import UserStore from 'src/stores/alt/stores/UserStore';
import UIStore from 'src/stores/alt/stores/UIStore';

Enzyme.configure({ adapter: new Adapter() });

describe('UserAuth: a link into My LabIMotion', () => {
  const currentUser = {
    id: 7, name: 'Paggy', matrix: 0, generic_admin: { elements: true },
  };
  const link = '/mydb?labimotion=designer-elements&fine_tune=u-1';

  // The user arrives as UserStore delivers it.
  const arrive = (wrapper, user) => {
    wrapper.instance().onChange({ currentUser: user });
    wrapper.update();
    return wrapper;
  };
  const render = (user = currentUser) => arrive(shallow(<UserAuth />), user);

  beforeEach(() => {
    sinon.stub(UserStore, 'listen');
    sinon.stub(UserStore, 'unlisten');
    ['fetchCurrentUser', 'fetchProfile', 'fetchGenericEls', 'fetchSegmentKlasses', 'fetchDatasetKlasses']
      .forEach((action) => sinon.stub(UserActions, action));
  });

  afterEach(() => {
    sinon.restore();
    window.history.replaceState({}, '', '/');
  });

  it('opens My LabIMotion on the page and template it names, and takes it out of the address', () => {
    window.history.replaceState({}, '', link);

    const page = render().find(MyLabimotion);

    expect(page.exists()).toBe(true);
    expect(page.prop('initialPage')).toBe('designer-elements');
    expect(page.prop('fineTune')).toBe('u-1');
    expect(window.location.search).toBe('');
  });

  it('keeps My LabIMotion closed for a user without a Designer right', () => {
    window.history.replaceState({}, '', link);

    expect(render({ ...currentUser, generic_admin: {} }).find(MyLabimotion).exists()).toBe(false);
  });

  it('keeps My LabIMotion closed for a user with only the genericElement matrix flag', () => {
    sinon.stub(UIStore, 'getState').returns({ ...UIStore.getState(), matrices: { genericElement: 1 } });
    window.history.replaceState({}, '', link);

    expect(render({ ...currentUser, matrix: 2, generic_admin: {} }).find(MyLabimotion).exists()).toBe(false);
  });

  it('does not open My LabIMotion from the link when the rights arrive later', () => {
    window.history.replaceState({}, '', link);
    const wrapper = render({ ...currentUser, generic_admin: {} });

    arrive(wrapper, currentUser);

    expect(wrapper.find(MyLabimotion).exists()).toBe(false);
  });

  it('keeps My LabIMotion open when the rights change while it is open', () => {
    window.history.replaceState({}, '', '/mydb');
    const wrapper = render();
    wrapper.instance().handleLabimotionShow();

    arrive(wrapper, { ...currentUser, generic_admin: {} });

    expect(wrapper.find(MyLabimotion).exists()).toBe(true);
  });

  it('keeps My LabIMotion closed without one', () => {
    window.history.replaceState({}, '', '/mydb');

    expect(render().find(MyLabimotion).exists()).toBe(false);
  });

  it('drops the link when My LabIMotion closes', () => {
    window.history.replaceState({}, '', link);
    const wrapper = render();

    wrapper.find(MyLabimotion).prop('closeSettings')();

    expect(wrapper.state('labimotionLink')).toBeNull();
  });

  it('opens My LabIMotion from the menu on its first page', () => {
    window.history.replaceState({}, '', link);
    const wrapper = render();

    wrapper.instance().handleLabimotionShow();
    wrapper.update();

    expect(wrapper.find(MyLabimotion).prop('initialPage')).toBeNull();
    expect(wrapper.find(MyLabimotion).prop('fineTune')).toBeNull();
  });
});

describe('UserAuth: the user menu in My LabIMotion', () => {
  const currentUser = {
    id: 7,
    name: 'Paggy',
    email: 'paggy@example.org',
    unconfirmed_email: '',
    matrix: 0,
    generic_admin: { elements: true },
  };
  let wrapper;

  const menu = () => shallow(<div>{wrapper.find(MyLabimotion).prop('userMenu')}</div>);
  const entry = (root, text) => root.find('DropdownItem').filterWhere((item) => item.prop('children') === text);
  const topbarEntry = (text) => entry(wrapper, text);

  beforeEach(() => {
    sinon.stub(UserStore, 'listen');
    sinon.stub(UserStore, 'unlisten');
    ['fetchCurrentUser', 'fetchProfile', 'fetchGenericEls', 'fetchSegmentKlasses', 'fetchDatasetKlasses']
      .forEach((action) => sinon.stub(UserActions, action));
    wrapper = shallow(<UserAuth />);
    wrapper.instance().onChange({ currentUser });
    wrapper.instance().handleLabimotionShow();
    wrapper.update();
  });

  afterEach(() => sinon.restore());

  it("names the user and offers the topbar's entries, without My LabIMotion itself", () => {
    expect(menu().find('DropdownToggle').children().last()
      .text()).toBe('Paggy');
    expect(entry(menu(), 'My Labels').exists()).toBe(true);
    expect(entry(menu(), 'My LabIMotion').exists()).toBe(false);
    expect(topbarEntry('My LabIMotion').exists()).toBe(true);
  });

  it('opens Settings over My LabIMotion, which stays open underneath', () => {
    entry(menu(), 'Settings').prop('onClick')();
    wrapper.update();

    const overlays = wrapper.findWhere((node) => [MyLabimotion, AccountProfile].includes(node.type()));
    expect(overlays.map((node) => node.type())).toEqual([MyLabimotion, AccountProfile]);

    wrapper.find(MyLabimotion).prop('closeSettings')();
    wrapper.update();
    expect(wrapper.find(MyLabimotion).exists()).toBe(true);
  });

  it('closes My LabIMotion again once Settings is closed', () => {
    entry(menu(), 'Settings').prop('onClick')();
    wrapper.update();
    wrapper.find(AccountProfile).prop('closeSettings')();
    wrapper.update();

    wrapper.find(MyLabimotion).prop('closeSettings')();
    wrapper.update();
    expect(wrapper.find(MyLabimotion).exists()).toBe(false);
  });
});
