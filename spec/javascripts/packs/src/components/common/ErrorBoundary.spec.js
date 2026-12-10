/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ErrorBoundary from 'src/components/common/ErrorBoundary';

configure({ adapter: new Adapter() });

let shouldThrow = true;
function Panel({ label }) {
  if (shouldThrow) throw new Error(`cannot read ${label}`);
  return <p className="panel-content">{label}</p>;
}

function Page({ panelKey, resetKeys }) {
  return (
    <div className="page">
      <span className="sibling">still here</span>
      <ErrorBoundary key={panelKey} resetKeys={resetKeys}>
        <Panel label={panelKey} />
      </ErrorBoundary>
    </div>
  );
}

describe('ErrorBoundary', () => {
  let consoleError;
  beforeEach(() => {
    shouldThrow = true;
    // React and the boundary both report the caught error; keep the test output quiet.
    consoleError = sinon.stub(console, 'error');
  });
  afterEach(() => consoleError.restore());

  it('renders the fallback in place of a child that throws, and keeps the rest of the tree', () => {
    const wrapper = mount(<Page panelKey="sample-1" />);

    expect(wrapper.find('.sibling').text()).toEqual('still here');
    expect(wrapper.text()).toContain('This panel could not be displayed.');
    expect(wrapper.text()).toContain('cannot read sample-1');
    expect(wrapper.find('.panel-content').exists()).toBe(false);
    expect(consoleError.calledWithMatch('A panel could not be displayed:')).toBe(true);
    wrapper.unmount();
  });

  it('renders the child again on "Try again"', () => {
    const wrapper = mount(<Page panelKey="sample-1" />);
    shouldThrow = false;

    wrapper.find('button').simulate('click');

    expect(wrapper.find('.panel-content').text()).toEqual('sample-1');
    expect(wrapper.text()).not.toContain('This panel could not be displayed.');
    wrapper.unmount();
  });

  it('starts over when its key changes to another element', () => {
    const wrapper = mount(<Page panelKey="sample-1" />);
    shouldThrow = false;

    wrapper.setProps({ panelKey: 'reaction-2' });
    wrapper.update();

    expect(wrapper.find('.panel-content').text()).toEqual('reaction-2');
    wrapper.unmount();
  });

  it('clears the error when one of its resetKeys changes', () => {
    const wrapper = mount(<Page panelKey="list" resetKeys={[1]} />);
    expect(wrapper.text()).toContain('This panel could not be displayed.');
    shouldThrow = false;

    wrapper.setProps({ resetKeys: [2] });
    wrapper.update();

    expect(wrapper.find('.panel-content').text()).toEqual('list');
    wrapper.unmount();
  });

  it('renders its children when nothing throws', () => {
    shouldThrow = false;
    const wrapper = mount(<Page panelKey="sample-3" />);

    expect(wrapper.find('.panel-content').text()).toEqual('sample-3');
    wrapper.unmount();
  });
});
