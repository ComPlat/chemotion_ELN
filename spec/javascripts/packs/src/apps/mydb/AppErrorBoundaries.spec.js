/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import { act } from 'react-dom/test-utils';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { rootStore } from 'src/stores/mobx/RootStore';
import App from 'src/apps/mydb/App';
import * as InboxModal from 'src/apps/mydb/inbox/InboxModal';
import * as SampleTaskInbox from 'src/components/sampleTaskInbox/SampleTaskInbox';
import * as Calendar from 'src/components/calendar/Calendar';
import * as FlowViewerModal from 'src/apps/generic/FlowViewerModal';
import * as Notifications from 'src/components/Notifications';
import * as WorkshopGuideDrawer from 'src/components/workshopGuide/WorkshopGuideDrawer';
import * as LoadingModal from 'src/components/common/LoadingModal';
import * as ProgressModal from 'src/components/common/ProgressModal';

configure({ adapter: new Adapter() });

// The app-level dialogs (inbox, weighing tasks, calendar, workflow viewer) sit outside the element
// panels; one that cannot render stored data (an inbox attachment, a calendar entry) must leave the
// others, and the app, in place.
function Broken() {
  throw new Error('cannot read stored data');
}
const named = (name) => function Item() { return <span className={`item-${name}`}>{name}</span>; };

const dialogs = {
  inbox: InboxModal,
  sampleTasks: SampleTaskInbox,
  calendar: Calendar,
  flowViewer: FlowViewerModal,
  notifications: Notifications,
  workshopGuide: WorkshopGuideDrawer,
};
const openers = {
  sampleTasks: () => rootStore.sampleTasks.toggleSampleTaskInbox(),
  calendar: () => rootStore.calendar.showCalendar(),
};

describe('error boundaries around the app-level dialogs', () => {
  let stubs;
  let wrapper;

  let userSnapshot;
  beforeEach(() => {
    userSnapshot = getSnapshot(rootStore.userStore);
    stubs = [
      sinon.stub(console, 'error'),
      sinon.stub(global, 'fetch').callsFake(() => new Promise(() => {})),
      sinon.stub(LoadingModal, 'default').value(named('loading')),
      sinon.stub(ProgressModal, 'default').value(named('progress')),
    ];
    // Without a current user the app renders only its dialogs.
    applySnapshot(rootStore.userStore, { ...getSnapshot(rootStore.userStore), currentUser: null });
  });
  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    stubs.forEach((s) => s.restore());
    applySnapshot(rootStore.userStore, userSnapshot);
    rootStore.sampleTasks.hideSampleTaskInbox();
    rootStore.calendar.closeCalendar();
  });

  Object.keys(dialogs).forEach((broken) => {
    it(`keeps the other dialogs when the ${broken} dialog throws`, () => {
      Object.entries(dialogs).forEach(([name, module]) => {
        stubs.push(sinon.stub(module, 'default').value(name === broken ? Broken : named(name)));
      });
      wrapper = mount(<DndProvider backend={HTML5Backend}><App /></DndProvider>);
      if (openers[broken]) act(openers[broken]);
      wrapper.update();

      expect(`${wrapper.text()} ${document.body.textContent}`).toMatch(/This (dialog|panel) could not be displayed\./);
      Object.keys(dialogs).filter((name) => name !== broken).forEach((name) => {
        expect(wrapper.find(`.item-${name}`).exists()).toBe(true);
      });
      expect(wrapper.find('.item-loading').exists()).toBe(true);
    });
  });

  // The calendar and the weighing tasks stay mounted while closed, and the calendar builds its
  // entries before handing show to the Modal: closing the error dialog must keep it closed.
  Object.keys(openers).forEach((broken) => {
    it(`keeps the ${broken} error dialog closed once closed`, () => {
      Object.entries(dialogs).forEach(([name, module]) => {
        stubs.push(sinon.stub(module, 'default').value(name === broken ? Broken : named(name)));
      });
      wrapper = mount(<DndProvider backend={HTML5Backend}><App /></DndProvider>);
      const shownModal = () => wrapper.find('Modal').filterWhere((n) => n.prop('show'));
      expect(shownModal().exists()).toBe(false);

      act(openers[broken]);
      wrapper.update();
      expect(shownModal().exists()).toBe(true);

      shownModal().find('button.btn-close').first().simulate('click');
      wrapper.update();
      expect(shownModal().exists()).toBe(false);
    });
  });
});
