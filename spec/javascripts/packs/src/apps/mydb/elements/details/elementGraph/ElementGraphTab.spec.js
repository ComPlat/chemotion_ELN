/* eslint-disable import/no-unresolved, no-undef */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { act } from 'react-dom/test-utils';
// Preloaded to break a circular import in the models (reached through routesUtils).
import 'src/models/Component';
import ElementGraphTab from 'src/apps/mydb/elements/details/elementGraph/ElementGraphTab';
import * as CanvasModule from 'src/apps/mydb/elements/details/elementGraph/ElementGraphCanvas';
import ElementGraphFetcher from 'src/fetchers/ElementGraphFetcher';

configure({ adapter: new Adapter() });

const node = (type, id, label) => ({
  id: `${type}:${id}`, type, element_id: id, label,
});

const graphOf = (nodes, extra = {}) => ({
  root: nodes[0].id, radius: 5, truncated: false, nodes, edges: [], ...extra,
});

const flush = async (wrapper) => {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  wrapper.update();
};

describe('ElementGraphTab', () => {
  let fetchStub;
  const sample = node('sample', 1, 'S-1');
  const reaction = node('reaction', 2, 'R-2');
  const full = graphOf([sample, reaction]);
  const element = { id: 1, type: 'sample', updated_at: 'a', isNew: false };

  beforeEach(() => {
    window.localStorage.clear();
    sinon.stub(CanvasModule, 'default').callsFake(() => <div className="stub-canvas" />);
    fetchStub = sinon.stub(ElementGraphFetcher, 'fetch').resolves(full);
  });
  afterEach(() => {
    sinon.restore();
    window.localStorage.clear();
  });

  const mountTab = async (props = {}) => {
    const wrapper = mount(<ElementGraphTab element={element} {...props} />);
    await flush(wrapper);
    return wrapper;
  };

  it('fetches with radius 5 and renders the canvas', async () => {
    const wrapper = await mountTab();
    expect(fetchStub.calledOnce).toBe(true);
    expect(fetchStub.firstCall.args[0]).toEqual({ elementType: 'sample', elementId: 1, radius: 5 });
    expect(wrapper.find('.stub-canvas')).toHaveLength(1);
  });

  it('uses the elementType override', async () => {
    await mountTab({ element: { ...element, type: 'MyKlass' }, elementType: 'element' });
    expect(fetchStub.firstCall.args[0].elementType).toBe('element');
  });

  it('refetches when the radius changes', async () => {
    const wrapper = await mountTab();
    wrapper.find('select').simulate('change', { target: { value: '3' } });
    await flush(wrapper);
    expect(fetchStub.calledTwice).toBe(true);
    expect(fetchStub.secondCall.args[0].radius).toBe(3);
  });

  it('shows an error and retries', async () => {
    fetchStub.onFirstCall().rejects(new Error('boom'));
    const wrapper = await mountTab();
    expect(wrapper.find('.alert-danger').text()).toContain('boom');
    wrapper.find('.alert-danger button').simulate('click');
    await flush(wrapper);
    expect(fetchStub.calledTwice).toBe(true);
    expect(wrapper.find('.alert-danger')).toHaveLength(0);
    expect(wrapper.find('.stub-canvas')).toHaveLength(1);
  });

  it('shows the empty state when only the root exists', async () => {
    fetchStub.resolves(graphOf([sample]));
    const wrapper = await mountTab();
    expect(wrapper.text()).toContain('No related elements');
    expect(wrapper.find('.stub-canvas')).toHaveLength(0);
  });

  it('shows the truncated warning', async () => {
    fetchStub.resolves({ ...full, truncated: true });
    const wrapper = await mountTab();
    expect(wrapper.find('.alert-warning').text()).toContain('Showing the first 500 elements.');
  });

  it('refetches when updated_at changes', async () => {
    const wrapper = await mountTab();
    wrapper.setProps({ element: { ...element, updated_at: 'b' } });
    await flush(wrapper);
    expect(fetchStub.calledTwice).toBe(true);
  });

  it('re-roots on recenter and goes back', async () => {
    const wrapper = await mountTab();
    expect(wrapper.find('button.back-button')).toHaveLength(0);
    fetchStub.resolves(graphOf([reaction, sample]));
    await act(async () => { wrapper.find('.stub-canvas').parent().props().onRecenter(reaction); });
    await flush(wrapper);
    expect(fetchStub.secondCall.args[0]).toEqual({ elementType: 'reaction', elementId: 2, radius: 5 });
    expect(wrapper.find('button.back-button').text()).toBe('Back to S-1');

    fetchStub.resolves(full);
    wrapper.find('button.back-button').simulate('click');
    await flush(wrapper);
    expect(fetchStub.thirdCall.args[0]).toEqual({ elementType: 'sample', elementId: 1, radius: 5 });
    expect(wrapper.find('button.back-button')).toHaveLength(0);
  });

  it('ignores recenter on non-root types', async () => {
    const wrapper = await mountTab();
    await act(async () => { wrapper.find('.stub-canvas').parent().props().onRecenter(node('literature', 9, 'L')); });
    await flush(wrapper);
    expect(fetchStub.calledOnce).toBe(true);
  });

  describe('relation filter', () => {
    const lit = node('literature', 5, 'L');
    const withRef = graphOf([sample, reaction, lit], {
      edges: [
        { id: 'a', source: 'sample:1', target: 'reaction:2', relation: 'starting_material' },
        { id: 'b', source: 'sample:1', target: 'literature:5', relation: 'reference' },
      ],
    });

    it('filters what is passed to the canvas and persists the choice', async () => {
      fetchStub.resolves(withRef);
      const wrapper = await mountTab();
      expect(wrapper.find('.stub-canvas').parent().props().graph).toBe(withRef);

      wrapper.find('input#element-graph-filter-references').simulate('change');
      wrapper.update();
      const passed = wrapper.find('.stub-canvas').parent().props().graph;
      expect(passed.nodes.map((x) => x.id)).toEqual(['sample:1', 'reaction:2']);
      expect(wrapper.find('input#element-graph-filter-references').props().checked).toBe(false);
      expect(JSON.parse(window.localStorage.getItem('elementGraph.hiddenRelations'))).toEqual(['references']);
      expect(fetchStub.calledOnce).toBe(true);

      wrapper.find('input#element-graph-filter-references').simulate('change');
      wrapper.update();
      expect(wrapper.find('.stub-canvas').parent().props().graph).toBe(withRef);
      expect(JSON.parse(window.localStorage.getItem('elementGraph.hiddenRelations'))).toEqual([]);
    });

    it('initialises from localStorage', async () => {
      window.localStorage.setItem('elementGraph.hiddenRelations', '["references"]');
      fetchStub.resolves(withRef);
      const wrapper = await mountTab();
      expect(wrapper.find('input#element-graph-filter-references').props().checked).toBe(false);
      expect(wrapper.find('.stub-canvas').parent().props().graph.nodes).toHaveLength(2);
    });

    it('keeps the empty state based on the unfiltered graph', async () => {
      fetchStub.resolves(withRef);
      window.localStorage.setItem('elementGraph.hiddenRelations', '["references","reactions"]');
      const wrapper = await mountTab();
      expect(wrapper.text()).not.toContain('No related elements');
      expect(wrapper.find('.stub-canvas')).toHaveLength(1);
    });
  });
});
