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

  it('shows the error message as text, not as markup', () => {
    const wrapper = mount(<Page panelKey={'<img src="x" onerror="alert(1)">'} />);

    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.text()).toContain('<img src="x" onerror="alert(1)">');
    wrapper.unmount();
  });

  it('keeps the state of its children across re-renders with the same key', () => {
    shouldThrow = false;
    function Field() {
      const [value, setValue] = React.useState('');
      return <input className="field" value={value} onChange={(e) => setValue(e.target.value)} />;
    }
    function Details({ panelKey, title }) {
      return (
        <div title={title}>
          <ErrorBoundary key={panelKey} resetKeys={[panelKey]}><Field /></ErrorBoundary>
        </div>
      );
    }
    const wrapper = mount(<Details panelKey="sample-1" title="a" />);
    wrapper.find('input.field').simulate('change', { target: { value: 'typed' } });

    wrapper.setProps({ title: 'b' });
    wrapper.update();

    expect(wrapper.find('input.field').prop('value')).toEqual('typed');
    wrapper.unmount();
  });

  describe('around a dialog (onHide)', () => {
    function Dialog() {
      if (shouldThrow) throw new Error('cannot read title');
      return <p className="dialog-content">dialog</p>;
    }
    function Host({ onClose }) {
      const [open, setOpen] = React.useState(true);
      const close = () => { setOpen(false); onClose(); };
      return (
        <div className="host">
          <span className="sibling">still here</span>
          <ErrorBoundary onHide={close}>
            {open && <Dialog />}
          </ErrorBoundary>
        </div>
      );
    }

    it('shows the error in a dialog of its own, and keeps the rest of the tree', () => {
      const wrapper = mount(<Host onClose={() => {}} />);

      expect(wrapper.find('.sibling').text()).toEqual('still here');
      expect(document.body.textContent).toContain('This dialog could not be displayed.');
      expect(document.body.textContent).toContain('cannot read title');
      expect(wrapper.find('.dialog-content').exists()).toBe(false);
      wrapper.unmount();
    });

    it('closes the dialog that failed when the error dialog is closed', () => {
      const onClose = sinon.spy();
      const wrapper = mount(<Host onClose={onClose} />);

      wrapper.find('button.btn-close').simulate('click');
      wrapper.update();

      expect(onClose.calledOnce).toBe(true);
      expect(wrapper.find('.dialog-content').exists()).toBe(false);
      expect(wrapper.find('.sibling').text()).toEqual('still here');
      expect(wrapper.find('Modal').exists()).toBe(false);
      wrapper.unmount();
    });

    // A dialog that stays mounted while closed can throw while closed too (it builds its content
    // before handing show to the Modal); closing the error dialog must not render it again at once.
    it('keeps the error dialog closed once closed, and shows it again when the dialog is opened again', () => {
      function EagerDialog() {
        throw new Error('cannot read title');
      }
      function AlwaysMountedHost() {
        const [open, setOpen] = React.useState(true);
        return (
          <div className="host">
            <button type="button" className="reopen" onClick={() => setOpen(true)}>open</button>
            <ErrorBoundary show={open} onHide={() => setOpen(false)}>
              <EagerDialog show={open} />
            </ErrorBoundary>
          </div>
        );
      }
      const shownModal = (w) => w.find('Modal').filterWhere((n) => n.prop('show'));
      const wrapper = mount(<AlwaysMountedHost />);
      expect(shownModal(wrapper).exists()).toBe(true);

      wrapper.find('button.btn-close').simulate('click');
      wrapper.update();
      expect(shownModal(wrapper).exists()).toBe(false);

      wrapper.find('button.reopen').simulate('click');
      wrapper.update();
      expect(shownModal(wrapper).exists()).toBe(true);
      expect(document.body.textContent).toContain('cannot read title');
      wrapper.unmount();
    });
  });

  // A host that builds the content of a child in its own render (a list over stored data) passes it as a
  // function, so that it is built inside the boundary.
  describe('with a function as its child', () => {
    function Host({ items }) {
      return (
        <div className="host">
          <span className="sibling">still here</span>
          <ErrorBoundary>
            {() => items.map((item) => <p className="item" key={item.id}>{item.label.toUpperCase()}</p>)}
          </ErrorBoundary>
        </div>
      );
    }

    it('catches what the function throws and keeps the host', () => {
      const wrapper = mount(<Host items={[{ id: 1, label: null }]} />);

      expect(wrapper.find('.sibling').text()).toEqual('still here');
      expect(wrapper.text()).toContain('This panel could not be displayed.');
      wrapper.unmount();
    });

    it('renders what the function returns', () => {
      const wrapper = mount(<Host items={[{ id: 1, label: 'a' }]} />);

      expect(wrapper.find('.item').text()).toEqual('A');
      wrapper.unmount();
    });
  });

  // In the top bar (35px) and the collapsed sidebar the panel notice does not fit.
  describe('compact', () => {
    function Bar() {
      return (
        <div className="bar">
          <span className="sibling">still here</span>
          <ErrorBoundary compact><Panel label="bell" /></ErrorBoundary>
        </div>
      );
    }

    it('shows a small button with the error in its title instead of the panel notice', () => {
      const wrapper = mount(<Bar />);

      expect(wrapper.find('.sibling').text()).toEqual('still here');
      expect(wrapper.text()).not.toContain('This panel could not be displayed.');
      const button = wrapper.find('button');
      expect(button.length).toBe(1);
      expect(button.prop('title')).toContain('This could not be displayed: cannot read bell');
      wrapper.unmount();
    });

    it('renders the child again when the button is clicked', () => {
      const wrapper = mount(<Bar />);
      shouldThrow = false;

      wrapper.find('button').simulate('click');

      expect(wrapper.find('.panel-content').text()).toEqual('bell');
      wrapper.unmount();
    });
  });

  it('renders its children when nothing throws', () => {
    shouldThrow = false;
    const wrapper = mount(<Page panelKey="sample-3" />);

    expect(wrapper.find('.panel-content').text()).toEqual('sample-3');
    wrapper.unmount();
  });
});
