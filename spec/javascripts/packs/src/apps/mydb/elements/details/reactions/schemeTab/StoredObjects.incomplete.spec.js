/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

// eslint-disable-next-line no-unused-vars
import ElementStore from 'src/stores/alt/stores/ElementStore';
import ReactionDetailsScheme from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionDetailsScheme';
import GeneralProcedureDnD from 'src/apps/mydb/elements/details/reactions/schemeTab/GeneralProcedureDnD';
import ReactionMaterialComponentsGroup
  from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionMaterialComponentsGroup';

configure({ adapter: new Adapter() });

// POST and PUT /api/v1/reactions take vessel_size and origin as any Hash, and PUT /api/v1/samples/:id takes the
// solvent entries as any Hash, so the values the scheme tab shows can be objects.
describe('reaction scheme tab with stored values that are objects', () => {
  const renderVesselSize = (vesselSize) => mount(
    ReactionDetailsScheme.prototype.reactionVesselSize.call({ props: { reaction: { vessel_size: vesselSize } } })
  );

  [{ amount: 5, unit: {} }, { amount: 5, unit: ['ml'] }].forEach((vesselSize) => {
    it(`shows the vessel size ${JSON.stringify(vesselSize)}`, () => {
      const wrapper = renderVesselSize(vesselSize);

      expect(wrapper.find('button').text()).toBe('ml');
      wrapper.unmount();
    });
  });

  it('shows the vessel size and its unit', () => {
    const wrapper = renderVesselSize({ amount: 5, unit: 'l' });

    expect(wrapper.find('button').text()).toBe('l');
    expect(wrapper.find('input').prop('value')).toBe(5);
    wrapper.unmount();
  });

  const renderGeneralProcedure = (origin) => mount(
    <GeneralProcedureDnD.DecoratedComponent
      connectDropTarget={(element) => element}
      isOver={false}
      canDrop={false}
      reaction={{ role: 'parts', origin }}
    />
  );

  [{ id: 1, short_label: {} }, { id: 1, short_label: 7 }].forEach((origin) => {
    it(`shows the general procedure of a part whose origin is ${JSON.stringify(origin)}`, () => {
      const wrapper = renderGeneralProcedure(origin);

      expect(wrapper.find('.gp-drop-zone').length).toBe(1);
      wrapper.unmount();
    });
  });

  it('links the general procedure of a part', () => {
    const wrapper = renderGeneralProcedure({ id: 1, short_label: 'R1' });

    expect(wrapper.find('a').text()).toBe('R1');
    wrapper.unmount();
  });

  const renderSolvent = (solvent) => mount(
    <table><tbody>{ReactionMaterialComponentsGroup.prototype.renderSolventRow.call({}, solvent)}</tbody></table>
  );

  [{}, { name: 'water' }, ['water']].forEach((label) => {
    it(`shows a solvent of a mixture whose label is ${JSON.stringify(label)}`, () => {
      const wrapper = renderSolvent({ label, ratio: 1 });

      expect(wrapper.find('td').first().text()).toBe('');
      wrapper.unmount();
    });
  });

  it('shows the label of a solvent of a mixture', () => {
    const wrapper = renderSolvent({ label: 'Water', ratio: 1 });

    expect(wrapper.find('td').first().text()).toBe('Water');
    wrapper.unmount();
  });
});
