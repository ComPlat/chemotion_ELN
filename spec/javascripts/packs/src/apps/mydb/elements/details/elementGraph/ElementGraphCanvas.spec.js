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
  GraphToolbar, canvasStyle, wrapperStyle, tooltipLines, tooltipImage, tooltipPosition, TOOLTIP_WIDTH,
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

  it('tooltipImage shows the structure only for unrestricted nodes with an image', () => {
    expect(tooltipImage({ svg_path: '/images/samples/a.svg' })).toBe('/images/samples/a.svg');
    expect(tooltipImage({ svg_path: '/images/samples/a.svg', restricted: true })).toBe(null);
    expect(tooltipImage({ svg_path: null })).toBe(null);
  });

  it('tooltipPosition stays inside the canvas', () => {
    const canvas = { width: 800, height: 600 };
    expect(tooltipPosition({ x: 100, y: 100 }, canvas, 3, true)).toEqual({ x: 112, y: 112 });
    const right = tooltipPosition({ x: 700, y: 100 }, canvas, 3, true);
    expect(right.x + TOOLTIP_WIDTH).toBeLessThanOrEqual(700);
    const bottom = tooltipPosition({ x: 100, y: 550 }, canvas, 3, true);
    expect(bottom.y).toBeLessThan(550);
    expect(tooltipPosition({ x: 100, y: 590 }, canvas, 1, false).y).toBeLessThan(590);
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
