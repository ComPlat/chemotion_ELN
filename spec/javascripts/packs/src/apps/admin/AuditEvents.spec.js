/* eslint-disable import/no-unresolved */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { act } from 'react-dom/test-utils';
import AuditEvents from 'src/apps/admin/AuditEvents';
import AuditEventsFetcher from 'src/fetchers/AuditEventsFetcher';

// own adapter setup, so the spec also runs on its own (not only after one that sets it)
Enzyme.configure({ adapter: new Adapter() });

describe('AuditEvents', () => {
  let fetchEvents;
  let fetchActions;
  const mounted = [];

  const eventsPayload = {
    audit_events: [
      {
        id: 2,
        action: 'guest.login',
        actor_type: 'user',
        actor_id: 7,
        actor_name: 'Guest User (guest)',
        subject_type: null,
        subject_id: null,
        metadata: { federated_id: 'idp.example#g', guest: true },
        created_at: '2026-08-31T10:00:00Z',
      },
      {
        id: 1,
        action: 'config.changed',
        actor_type: 'system',
        actor_id: null,
        actor_name: 'system',
        subject_type: null,
        subject_id: null,
        metadata: {},
        created_at: '2026-08-31T09:00:00Z',
      },
    ],
  };

  beforeEach(() => {
    fetchEvents = sinon.stub(AuditEventsFetcher, 'fetchEvents').resolves(eventsPayload);
    fetchActions = sinon.stub(AuditEventsFetcher, 'fetchActions').resolves({ actions: ['guest.login'] });
  });

  afterEach(() => {
    fetchEvents.restore();
    fetchActions.restore();
    while (mounted.length) { mounted.pop().unmount(); }
  });

  const mountPage = async () => {
    const wrapper = mount(<AuditEvents />);
    mounted.push(wrapper);
    // let the fetch promises resolve
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    wrapper.update();
    return wrapper;
  };

  it('renders fetched events with actions and actor names', async () => {
    const wrapper = await mountPage();
    const table = wrapper.find('[data-testid="audit-events-table"]').hostNodes();
    expect(table.text()).toContain('guest.login');
    expect(table.text()).toContain('Guest User (guest)');
    expect(table.text()).toContain('config.changed');
  });

  it('refetches with actor_type=guest when the guest filter is chosen', async () => {
    const wrapper = await mountPage();
    fetchEvents.resetHistory();
    // The filter is a react-select: data-testid stays on the component (not a
    // DOM node), so drive its onChange with an option like the menu would.
    await act(async () => {
      wrapper.find('[data-testid="actor-type-filter"]').first().props()
        .onChange({ value: 'guest', label: 'Guest activity' });
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    expect(fetchEvents.called).toBe(true);
    expect(fetchEvents.lastCall.args[0].actor_type).toEqual('guest');
  });

  it('shows no pagination when everything fits on one page', async () => {
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="audit-events-pagination"]').hostNodes().length).toBe(0);
  });

  it('paginates from the total page count and fetches the chosen page', async () => {
    fetchEvents.resolves({ ...eventsPayload, page: 1, pages: 3 });
    const wrapper = await mountPage();
    const pagination = wrapper.find('[data-testid="audit-events-pagination"]').hostNodes();
    expect(pagination.length).toBe(1);
    expect(pagination.find('.page-item').map((item) => item.text())).toContain('3');

    fetchEvents.resetHistory();
    pagination.find('a.page-link').filterWhere((link) => link.text() === '2').simulate('click');
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(fetchEvents.calledOnce).toBe(true);
    expect(fetchEvents.lastCall.args[0].page).toEqual(2);
  });
});
