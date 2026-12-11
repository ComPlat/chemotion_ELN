/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { act } from 'react-dom/test-utils';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';

import { rootStore } from 'src/stores/mobx/RootStore';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import Topbar from 'src/apps/mydb/mainNavigation/topbar/Topbar';
import BaseNavigation from 'src/components/navigation/BaseNavigation';
import UserAuth from 'src/components/navigation/UserAuth';
import * as InboxButton from 'src/apps/mydb/mainNavigation/topbar/InboxButton';
import * as OpenCalendarButton from 'src/components/calendar/OpenCalendarButton';
import * as NoticeButton from 'src/apps/mydb/mainNavigation/topbar/NoticeButton';
import * as ScanCodeButton from 'src/components/navigation/ScanCodeButton';
import * as SupportMenuButton from 'src/components/navigation/SupportMenuButton';
import * as UserAuthModule from 'src/components/navigation/UserAuth';
import * as AccountProfile from 'src/components/userSettings/AccountProfile';
import * as UserLabels from 'src/components/UserLabels';
import * as useWeighingTasksEnabled from 'src/components/sampleTaskInbox/useWeighingTasksEnabled';

configure({ adapter: new Adapter() });

// The top bar and the dialogs of the user menu sit outside the element panels; one that cannot
// render stored data (a notification, the user's profile or affiliations) must leave the rest usable.
function Broken({ show, showLabelModal }) {
  if (show === false || showLabelModal === false) return null;
  throw new Error('cannot read stored data');
}
const named = (name) => function Item() { return <span className={`item-${name}`}>{name}</span>; };
const pageText = () => document.body.textContent;
const userMenu = (wrapper) => wrapper.find('.dropdown-toggle').hostNodes().text();

describe('error boundaries around the top bar and the user menu', () => {
  let stubs;
  let wrapper;
  const stub = (module, value, key = 'default') => stubs.push(sinon.stub(module, key).value(value));

  let userSnapshot;
  beforeEach(() => {
    userSnapshot = getSnapshot(rootStore.userStore);
    stubs = [sinon.stub(console, 'error')];
    applySnapshot(rootStore.userStore, {
      ...getSnapshot(rootStore.userStore),
      currentUser: { id: 1, name: 'T User', initials: 'TU', type: 'Person' },
    });
    // Closing the settings reloads the current user; keep the one set above.
    stubs.push(sinon.stub(UsersFetcher, 'fetchCurrentUser').resolves({ error: 'offline' }));
  });
  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    stubs.forEach((s) => s.restore());
    applySnapshot(rootStore.userStore, userSnapshot);
  });

  it('shows a compact fallback in place of one top bar item and keeps the others', () => {
    stub(useWeighingTasksEnabled, () => false);
    stub(InboxButton, Broken);
    stub(OpenCalendarButton, named('calendar'));
    stub(NoticeButton, named('notices'));
    stub(ScanCodeButton, named('scan'));
    stub(SupportMenuButton, named('support'));
    stub(UserAuthModule, named('user'));
    wrapper = mount(<Topbar />);

    // the top bar is 35px high: a small button with the error in its title, no panel notice
    expect(wrapper.text()).not.toContain('This panel could not be displayed.');
    expect(wrapper.find('button[title^="This could not be displayed"]').exists()).toBe(true);
    ['calendar', 'notices', 'scan', 'support', 'user'].forEach((name) => {
      expect(wrapper.find(`.item-${name}`).exists()).toBe(true);
    });
  });

  it('shows the fallback in place of the user menu of the other apps and keeps their navigation', () => {
    stub(UserAuthModule, Broken);
    stub(SupportMenuButton, named('support'));
    wrapper = mount(<BaseNavigation />);

    expect(wrapper.text()).toContain('This panel could not be displayed.');
    expect(wrapper.find('.item-support').exists()).toBe(true);
  });

  it('shows settings that throw as an error dialog and keeps the user menu', () => {
    stub(AccountProfile, Broken);
    wrapper = mount(<UserAuth />);

    act(() => { window.dispatchEvent(new Event('chemotion:open-settings')); });
    wrapper.update();

    expect(pageText()).toContain('This dialog could not be displayed.');
    expect(userMenu(wrapper)).toContain('T User');

    wrapper.find('button.btn-close').simulate('click');
    wrapper.update();
    expect(pageText()).not.toContain('This dialog could not be displayed.');
    expect(userMenu(wrapper)).toContain('T User');
  });

  it('shows the labels dialog that throws as an error dialog and keeps the user menu', () => {
    stub(UserLabels, Broken, 'UserLabelModal');
    wrapper = mount(<UserAuth />);

    wrapper.find('.dropdown-toggle').hostNodes().simulate('click');
    wrapper.find('.dropdown-item').hostNodes().filterWhere((n) => n.text() === 'My Labels').simulate('click');

    expect(pageText()).toContain('This dialog could not be displayed.');
    expect(userMenu(wrapper)).toContain('T User');
  });
});
