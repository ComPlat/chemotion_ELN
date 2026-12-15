import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { ReactFlowProvider } from 'reactflow';
import ElementGraphNode from 'src/apps/mydb/elements/details/elementGraph/ElementGraphNode';

configure({ adapter: new Adapter() });

const render = (data) => mount(
  <ReactFlowProvider>
    <ElementGraphNode data={data} />
  </ReactFlowProvider>
);

describe('ElementGraphNode', () => {
  const base = { id: 'sample:1', type: 'sample', element_id: 1, label: 'MS-1', restricted: false };

  it('shows a lock and no recenter button when restricted', () => {
    const wrapper = render({ ...base, restricted: true, onRecenter: () => {} });
    expect(wrapper.find('i.fa-lock')).toHaveLength(1);
    expect(wrapper.find('i.fa-crosshairs')).toHaveLength(0);
    expect(wrapper.find('.element-graph-node.restricted')).toHaveLength(1);
  });

  it('highlights the root and offers no recenter button', () => {
    const wrapper = render({ ...base, isRoot: true, onRecenter: () => {} });
    expect(wrapper.find('.element-graph-node.root')).toHaveLength(1);
    expect(wrapper.find('i.fa-crosshairs')).toHaveLength(0);
  });

  it('renders a hidden source and target handle on each side', () => {
    const wrapper = render({ ...base });
    ['top', 'right', 'bottom', 'left'].forEach((side) => {
      expect(wrapper.find(`.react-flow__handle[data-handleid="s-${side}"]`).exists()).toBe(true);
      expect(wrapper.find(`.react-flow__handle[data-handleid="t-${side}"]`).exists()).toBe(true);
    });
  });

  it('calls onRecenter from the button', () => {
    const onRecenter = sinon.spy();
    const wrapper = render({ ...base, onRecenter });
    wrapper.find('button').simulate('click');
    expect(onRecenter.calledOnce).toBe(true);
  });

  it('renders the structure image', () => {
    const wrapper = render({ ...base, svg_path: '/images/samples/a.svg' });
    expect(wrapper.find('img').prop('src')).toBe('/images/samples/a.svg');
  });
});
