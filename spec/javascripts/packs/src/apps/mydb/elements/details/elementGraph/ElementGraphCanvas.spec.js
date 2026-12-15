/* eslint-disable import/no-unresolved, no-undef */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { ReactFlowProvider } from 'reactflow';
// Preloaded to break a circular import in the models (reached through routesUtils).
import 'src/models/Component';
import {
  GraphToolbar, canvasStyle, wrapperStyle, tooltipLines,
} from 'src/apps/mydb/elements/details/elementGraph/ElementGraphCanvas';

configure({ adapter: new Adapter() });

describe('ElementGraphCanvas helpers', () => {
  it('canvasStyle fills the screen in fullscreen with a white background', () => {
    expect(canvasStyle(true).background).toBe('#fff');
    expect(canvasStyle(true).height).toBeUndefined();
    expect(canvasStyle(false).height).toBe('calc(100vh - 300px)');
  });

  it('wrapperStyle only applies in fullscreen', () => {
    expect(wrapperStyle(false)).toBeUndefined();
    expect(wrapperStyle(true)).toMatchObject({ height: '100vh', background: '#fff' });
  });

  it('tooltipLines lists the relations of the node', () => {
    const lines = tooltipLines(
      { id: 'a', type: 'sample', name: 'n' },
      [{ source: 'a', target: 'b', relation: 'x_rel' }]
    );
    expect(lines).toContainEqual(['Relations', 'x_rel']);
  });
});

describe('GraphToolbar', () => {
  const mountToolbar = (props = {}) => mount(
    <ReactFlowProvider>
      <GraphToolbar
        rootLabel="S-1"
        isFullscreen={false}
        canFullscreen
        onReset={() => {}}
        onToggleFullscreen={() => {}}
        {...props}
      />
    </ReactFlowProvider>
  );

  it('calls onReset from the Reset layout button', () => {
    const onReset = sinon.spy();
    const wrapper = mountToolbar({ onReset });
    wrapper.find('button[title="Reset layout"]').simulate('click');
    expect(onReset.calledOnce).toBe(true);
  });

  it('shows the fullscreen button and toggles', () => {
    const onToggleFullscreen = sinon.spy();
    const wrapper = mountToolbar({ onToggleFullscreen });
    wrapper.find('button[title="Fullscreen"]').simulate('click');
    expect(onToggleFullscreen.calledOnce).toBe(true);
  });

  it('uses the exit title and compress icon in fullscreen', () => {
    const wrapper = mountToolbar({ isFullscreen: true });
    expect(wrapper.find('button[title="Exit fullscreen"] i.fa-compress')).toHaveLength(1);
  });

  it('hides the fullscreen button when unsupported', () => {
    const wrapper = mountToolbar({ canFullscreen: false });
    expect(wrapper.find('button[title="Fullscreen"]')).toHaveLength(0);
    expect(wrapper.find('button[title="Reset layout"]')).toHaveLength(1);
  });
});
