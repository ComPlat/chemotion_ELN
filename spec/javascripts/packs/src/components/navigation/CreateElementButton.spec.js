import React from 'react';
import expect from 'expect';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';
import { act } from 'react-dom/test-utils';
import CreateElementButton from 'src/components/navigation/CreateElementButton';
import UIStore from 'src/stores/alt/stores/UIStore';
import UserStore from 'src/stores/alt/stores/UserStore';
import { PermissionConst } from 'src/utilities/PermissionConst';

Enzyme.configure({ adapter: new Adapter() });

describe('CreateElementButton collection states', () => {
  let wrapper;
  let container;

  const mountButton = (currentCollection) => {
    UIStore.getState.returns({ currentCollection });
    wrapper = mount(<CreateElementButton />, { attachTo: container });
    return wrapper;
  };

  beforeEach(() => {
    sinon.stub(UIStore, 'getState');
    sinon.stub(UserStore, 'getState').returns({ profile: { data: { layout: {} } } });
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    container.remove();
    sinon.restore();
  });

  it('disables Create in All and explains the collection requirement on keyboard focus', async () => {
    mountButton({ id: 1, label: 'All', is_locked: true });
    const explanation = wrapper.find('span.d-inline-block');
    expect(wrapper.find('button.create-element-button').prop('disabled')).toBe(true);
    expect(explanation.prop('tabIndex')).toBe(0);
    expect(explanation.prop('role')).toBe('button');
    expect(explanation.prop('aria-label')).toBe('Create');
    expect(explanation.prop('aria-disabled')).toBe(true);

    await act(async () => { explanation.getDOMNode().focus(); });
    expect(document.activeElement).toBe(explanation.getDOMNode());
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip).not.toBeNull();
    expect(tooltip.textContent).toContain('Select or create a collection under “My Collections”');
    expect(explanation.getDOMNode().getAttribute('aria-describedby')).toBe(tooltip.id);

    explanation.simulate('click');
    expect(wrapper.find('.dropdown-menu.show')).toHaveLength(0);
    ['Enter', ' '].forEach((key) => {
      explanation.simulate('keyDown', { key });
      expect(wrapper.find('.dropdown-menu.show')).toHaveLength(0);
    });
  });

  it('enables Create in an editable collection without an extra tab stop or tooltip', async () => {
    mountButton({ id: 2, label: 'Experiments', is_locked: false });
    const button = wrapper.find('button.create-element-button');
    expect(button.prop('disabled')).toBe(false);
    expect(wrapper.find('span[tabIndex=0]')).toHaveLength(0);
    expect(wrapper.find('span.d-inline-block')).toHaveLength(0);

    await act(async () => {
      button.getDOMNode().focus();
      wrapper.find('button.create-element-button').simulate('mouseOver', { relatedTarget: null });
    });
    expect(document.activeElement).toBe(button.getDOMNode());
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    button.simulate('click');
    expect(wrapper.find('.dropdown-menu.show')).toHaveLength(1);
  });

  it('disables Create in a read-only shared collection without misleading collection advice', async () => {
    mountButton({
      id: 3,
      label: 'Shared experiments',
      collection_share_id: 10,
      permission_level: PermissionConst.ReadElements,
    });
    expect(wrapper.find('button.create-element-button').prop('disabled')).toBe(true);
    expect(wrapper.find('span[tabIndex=0]')).toHaveLength(0);
    expect(wrapper.find('span.d-inline-block')).toHaveLength(0);

    await act(async () => {
      wrapper.find('button.create-element-button').simulate('mouseOver', { relatedTarget: null });
    });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('removes the focused explanation when changing collections and restores it on returning to All', async () => {
    const allCollection = { id: 1, label: 'All', is_locked: true };
    mountButton(allCollection);
    const originalTarget = wrapper.find('span.d-inline-block').getDOMNode();
    await act(async () => { originalTarget.focus(); });
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();

    act(() => {
      wrapper.instance().onUIStoreChange({
        currentCollection: { id: 2, label: 'Experiments', is_locked: false },
      });
    });
    wrapper.update();
    expect(wrapper.find('button.create-element-button').prop('disabled')).toBe(false);
    expect(wrapper.find('span.d-inline-block')).toHaveLength(0);
    expect(document.body.contains(originalTarget)).toBe(false);
    expect(document.activeElement).not.toBe(originalTarget);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    act(() => {
      wrapper.instance().onUIStoreChange({
        currentCollection: {
          id: 3,
          label: 'Shared experiments',
          collection_share_id: 10,
          permission_level: PermissionConst.ReadElements,
        },
      });
    });
    wrapper.update();
    expect(wrapper.find('button.create-element-button').prop('disabled')).toBe(true);
    expect(wrapper.find('span.d-inline-block')).toHaveLength(0);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    act(() => { wrapper.instance().onUIStoreChange({ currentCollection: allCollection }); });
    wrapper.update();
    const restoredTarget = wrapper.find('span.d-inline-block').getDOMNode();
    await act(async () => { restoredTarget.focus(); });
    expect(document.activeElement).toBe(restoredTarget);
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip).not.toBeNull();
    expect(restoredTarget.getAttribute('aria-describedby')).toBe(tooltip.id);
  });

  it('keeps distinct tooltip IDs and description links for two instances across re-renders', async () => {
    UIStore.getState.returns({ currentCollection: { id: 1, label: 'All', is_locked: true } });
    wrapper = mount(
      <div>
        <CreateElementButton />
        <CreateElementButton />
      </div>,
      { attachTo: container },
    );
    const controls = wrapper.find('span.d-inline-block');
    expect(controls).toHaveLength(2);

    await act(async () => {
      controls.at(0).getDOMNode().focus();
      controls.at(1).simulate('mouseOver', { relatedTarget: null });
    });
    const ids = controls.map((control) => control.getDOMNode().getAttribute('aria-describedby'));
    ids.forEach((id) => expect(id).toBeTruthy());
    expect(ids[0]).not.toBe(ids[1]);
    const tooltips = Array.from(document.querySelectorAll('[role="tooltip"]'));
    expect(tooltips).toHaveLength(2);
    expect(tooltips.map((tooltip) => tooltip.id).sort()).toEqual([...ids].sort());

    act(() => {
      wrapper.find(CreateElementButton).forEach((component) => component.instance().forceUpdate());
    });
    wrapper.update();
    const updatedIds = wrapper.find('span.d-inline-block')
      .map((control) => control.getDOMNode().getAttribute('aria-describedby'));
    expect(updatedIds).toEqual(ids);
    expect(Array.from(document.querySelectorAll('[role="tooltip"]')).map((tooltip) => tooltip.id).sort())
      .toEqual([...ids].sort());
  });
});
