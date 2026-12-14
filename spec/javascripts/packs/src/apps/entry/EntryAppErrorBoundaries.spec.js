/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import * as GenericUi from 'chem-generic-ui';

import { rootStore } from 'src/stores/mobx/RootStore';
import AdminHome from 'src/apps/admin/AdminHome';
import Home from 'src/apps/home/Home';
import GenericElementsAdmin from 'src/apps/generic/GenericElementsAdmin';
import GenericSegmentsAdmin from 'src/apps/generic/GenericSegmentsAdmin';
import GenericDatasetsAdmin from 'src/apps/generic/GenericDatasetsAdmin';
import * as AdminDashboard from 'src/apps/admin/AdminDashboard';
import * as BaseNavigation from 'src/components/navigation/BaseNavigation';
import * as WelcomeMessage from 'src/apps/home/WelcomeMessage';
import * as GenericUtils from 'src/apps/generic/GenericUtils';

configure({ adapter: new Adapter() });

// The admin pages, the generic designers and the home page have no error boundary of the mydb app
// above them; a page that cannot render stored data must leave the app's navigation in place.
function Broken() {
  throw new Error('cannot read stored data');
}
const named = (name) => function Item() { return <span className={`item-${name}`}>{name}</span>; };

describe('error boundaries in the other entry apps', () => {
  let stubs;
  let wrapper;
  const stub = (module, value, key = 'default') => stubs.push(sinon.stub(module, key).value(value));

  let matchMedia;
  let userSnapshot;
  beforeEach(() => {
    userSnapshot = getSnapshot(rootStore.userStore);
    stubs = [sinon.stub(console, 'error')];
    // the designers' grid asks for matchMedia, which jsdom does not provide
    ({ matchMedia } = global);
    global.matchMedia = global.matchMedia || (() => ({
      matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
    }));
    stub(BaseNavigation, named('navigation'));
    applySnapshot(rootStore.userStore, {
      ...getSnapshot(rootStore.userStore),
      currentUser: {
        id: 1,
        name: 'T User',
        initials: 'TU',
        type: 'Person',
        generic_admin: { elements: true, segments: true, datasets: true },
      },
    });
  });
  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    stubs.forEach((s) => s.restore());
    global.matchMedia = matchMedia;
    applySnapshot(rootStore.userStore, userSnapshot);
  });

  it('shows the fallback in place of an admin page, keeps the page list and renders the next page', () => {
    // The page list holds the page components themselves, so the dashboard's render is broken instead.
    stubs.push(sinon.stub(AdminDashboard.default.prototype, 'render').callsFake(Broken));
    wrapper = mount(<AdminHome />);

    expect(wrapper.text()).toContain('This panel could not be displayed.');
    expect(wrapper.find('.item-navigation').exists()).toBe(true);

    wrapper.find('TreeViewItem').filterWhere((n) => n.prop('title') === 'Info & Support Links').props().onClick();
    wrapper.update();
    expect(wrapper.text()).not.toContain('This panel could not be displayed.');
  });

  it('shows the fallback in place of the home page body and keeps the navigation', () => {
    stub(WelcomeMessage, Broken);
    wrapper = mount(<Home />);

    expect(wrapper.text()).toContain('This panel could not be displayed.');
    expect(wrapper.find('.item-navigation').exists()).toBe(true);
  });

  [
    ['elements', GenericElementsAdmin],
    ['segments', GenericSegmentsAdmin],
    ['datasets', GenericDatasetsAdmin],
  ].forEach(([name, Designer]) => {
    it(`shows the fallback in place of the ${name} designer and keeps its menu`, () => {
      stub(GenericUi, Broken, 'Designer');
      stub(GenericUtils, named('menu'), 'GenericMenu');
      wrapper = mount(<DndProvider backend={HTML5Backend}><Designer /></DndProvider>);

      expect(wrapper.text()).toContain('This panel could not be displayed.');
      expect(wrapper.find('.item-menu').exists()).toBe(true);
    });
  });
});
