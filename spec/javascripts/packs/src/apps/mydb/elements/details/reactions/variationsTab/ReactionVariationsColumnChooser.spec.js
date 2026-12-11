import React, { useState } from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { act } from 'react-dom/test-utils';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { DndProvider } from 'react-dnd';
import { TouchBackend } from 'react-dnd-touch-backend';
import ColumnChooser, { nextGroupVisibility }
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsColumnChooser';

configure({ adapter: new Adapter() });

/*
One chooser for the whole grid replaces "advanced mode" and the pickers in the group headers: every
group and column, the details the cells can show, show all and reset.
*/
describe('ReactionVariationsColumnChooser', () => {
  const groups = [
    {
      groupId: 'variation_fields',
      headerName: 'Variation',
      fixedPosition: true,
      columns: [{ colId: 'group', headerName: 'Group' }],
    },
    {
      groupId: 'starting_materials:0',
      headerName: 'Starting material 1',
      fixedPosition: false,
      columns: [
        { colId: 'starting_materials_0_mass', headerName: 'Mass' },
        { colId: 'starting_materials_0_amount', headerName: 'Amount' },
      ],
    },
  ];

  let wrapper;

  const render = (props = {}) => {
    const spies = {
      setColumnsHidden: sinon.spy(),
      onReorderGroups: sinon.spy(),
      onDetailsChange: sinon.spy(),
      onReset: sinon.spy(),
    };
    wrapper = mount(
      <DndProvider backend={TouchBackend}>
        <ColumnChooser
          groups={groups}
          hiddenColumns={[]}
          shownDetails={{ iupacNames: false, concentrationBasis: true, durationTimes: false }}
          {...spies}
          {...props}
        />
      </DndProvider>,
      { attachTo: document.body.appendChild(document.createElement('div')) }
    );
    act(() => { wrapper.find('button[title="Show or hide columns"]').simulate('click'); });
    wrapper.update();
    return spies;
  };

  afterEach(() => wrapper?.detach());

  const checkbox = (id) => wrapper.find(`input[id="${id}"]`);
  const clickButton = (text) => {
    act(() => { wrapper.find('button').filterWhere((button) => button.text() === text).simulate('click'); });
    wrapper.update();
  };

  it('is named for what it does and shown with the eye', () => {
    render();
    const toggle = wrapper.find('button[title="Show or hide columns"]');

    expect(toggle.text()).toContain('Show or hide columns');
    expect(toggle.find('i.fa-eye').exists()).toBe(true);
  });

  it('lists every group of the grid, the fixed ones too', () => {
    render();

    expect(checkbox('toggle-group-variation_fields').exists()).toBe(true);
    expect(checkbox('toggle-group-starting_materials:0').exists()).toBe(true);
  });

  it('hides a whole group that is all shown', () => {
    const { setColumnsHidden } = render();
    act(() => { checkbox('toggle-group-starting_materials:0').simulate('change'); });

    expect(setColumnsHidden.calledWith(['starting_materials_0_mass', 'starting_materials_0_amount'], true))
      .toBe(true);
  });

  it('shows the rest of a group that is partly hidden, which it marks as such', () => {
    const { setColumnsHidden } = render({ hiddenColumns: ['starting_materials_0_amount'] });
    const groupCheckbox = checkbox('toggle-group-starting_materials:0');

    expect(groupCheckbox.prop('checked')).toBe(false);
    expect(groupCheckbox.getDOMNode().indeterminate).toBe(true);
    act(() => { groupCheckbox.simulate('change'); });
    expect(setColumnsHidden.calledWith(['starting_materials_0_mass', 'starting_materials_0_amount'], false))
      .toBe(true);
  });

  it('shows and hides single columns of an unfolded group', () => {
    const { setColumnsHidden } = render({ hiddenColumns: ['starting_materials_0_amount'] });
    expect(checkbox('toggle-column-starting_materials_0_mass').exists()).toBe(false);

    act(() => {
      wrapper.find('button[aria-label="Show the columns of Starting material 1"]').simulate('click');
    });
    wrapper.update();

    expect(checkbox('toggle-column-starting_materials_0_mass').prop('checked')).toBe(true);
    expect(checkbox('toggle-column-starting_materials_0_amount').prop('checked')).toBe(false);
    act(() => {
      checkbox('toggle-column-starting_materials_0_amount').simulate('change', { target: { checked: true } });
    });
    expect(setColumnsHidden.calledWith(['starting_materials_0_amount'], false)).toBe(true);
  });

  it('switches the details the cells show', () => {
    const { onDetailsChange } = render();

    expect(checkbox('toggle-detail-iupacNames').prop('checked')).toBe(false);
    expect(checkbox('toggle-detail-concentrationBasis').prop('checked')).toBe(true);
    act(() => { checkbox('toggle-detail-iupacNames').simulate('change', { target: { checked: true } }); });
    expect(onDetailsChange.calledWith('iupacNames', true)).toBe(true);
  });

  it('shows every column, and resets to the default', () => {
    const { setColumnsHidden, onReset } = render({ hiddenColumns: ['group'] });

    clickButton('Show all');
    expect(setColumnsHidden.calledWith(
      ['group', 'starting_materials_0_mass', 'starting_materials_0_amount'], false
    )).toBe(true);
    clickButton('Reset to default');
    expect(onReset.calledOnce).toBe(true);
  });

  it('says on its button how many columns are hidden', () => {
    render({ hiddenColumns: ['group', 'starting_materials_0_amount', 'no_longer_a_column'] });

    expect(wrapper.find('button[title="Show or hide columns"]').text()).toContain('2 hidden');
  });

  /*
  Between all shown and all hidden a group passes a step that shows only the columns whose value differs
  between the rows - in both directions.
  */
  describe('the "differing only" step of a group', () => {
    const MASS = 'starting_materials_0_mass';
    const AMOUNT = 'starting_materials_0_amount';
    const VOLUME = 'starting_materials_0_volume';
    const threeColumnGroups = [{
      groupId: 'starting_materials:0',
      headerName: 'Starting material 1',
      fixedPosition: false,
      columns: [
        { colId: MASS, headerName: 'Mass' },
        { colId: AMOUNT, headerName: 'Amount' },
        { colId: VOLUME, headerName: 'Volume' },
      ],
    }];

    // The chooser with the grid's half of the bargain: hiding a column really hides it.
    const Harness = ({ initiallyHidden, differingColumns }) => {
      const [hidden, setHidden] = useState(initiallyHidden);
      const setColumnsHidden = (colIds, hide) => setHidden((previous) => (hide
        ? [...new Set([...previous, ...colIds])]
        : previous.filter((colId) => !colIds.includes(colId))));
      return (
        <ColumnChooser
          groups={threeColumnGroups}
          hiddenColumns={hidden}
          differingColumns={differingColumns}
          setColumnsHidden={setColumnsHidden}
          onReorderGroups={() => {}}
          shownDetails={{}}
          onDetailsChange={() => {}}
          onReset={() => {}}
        />
      );
    };

    const renderHarness = (initiallyHidden, differingColumns = [MASS]) => {
      wrapper = mount(
        <DndProvider backend={TouchBackend}>
          <Harness initiallyHidden={initiallyHidden} differingColumns={differingColumns} />
        </DndProvider>,
        { attachTo: document.body.appendChild(document.createElement('div')) }
      );
      act(() => { wrapper.find('button[title="Show or hide columns"]').simulate('click'); });
      wrapper.update();
    };

    const clickGroup = () => {
      act(() => { checkbox('toggle-group-starting_materials:0').simulate('change'); });
      wrapper.update();
    };
    const counter = () => wrapper.find('.reaction-variations-column-chooser__group span.text-muted').text();

    it('goes from all shown to the differing columns, then to all hidden', () => {
      renderHarness([]);
      expect(counter()).toBe('3/3');

      clickGroup();
      expect(counter()).toBe('1/3 differing');
      expect(checkbox('toggle-group-starting_materials:0').getDOMNode().indeterminate).toBe(true);

      clickGroup();
      expect(counter()).toBe('0/3');
    });

    it('goes from all hidden to the differing columns, then to all shown', () => {
      renderHarness([MASS, AMOUNT, VOLUME]);

      clickGroup();
      expect(counter()).toBe('1/3 differing');

      clickGroup();
      expect(counter()).toBe('3/3');
    });

    it('has no such step when no column of the group differs', () => {
      renderHarness([], []);

      clickGroup();
      expect(counter()).toBe('0/3');
      clickGroup();
      expect(counter()).toBe('3/3');
    });

    it('has no such step when every column of the group differs', () => {
      renderHarness([], [MASS, AMOUNT, VOLUME]);

      clickGroup();
      expect(counter()).toBe('0/3');
    });

    describe('nextGroupVisibility', () => {
      const colIds = [MASS, AMOUNT, VOLUME];

      it('shows a group in full that is partly shown in some other way', () => {
        expect(nextGroupVisibility(colIds, [AMOUNT], [MASS], null))
          .toEqual({ show: colIds, hide: [], direction: null });
      });

      it('leaves the step the way it was entered', () => {
        expect(nextGroupVisibility(colIds, [MASS], [MASS], 'hiding').hide).toEqual(colIds);
        expect(nextGroupVisibility(colIds, [MASS], [MASS], 'showing').show).toEqual(colIds);
      });

      it('remembers the direction on entering the step', () => {
        expect(nextGroupVisibility(colIds, colIds, [MASS], null))
          .toEqual({ show: [MASS], hide: [AMOUNT, VOLUME], direction: 'hiding' });
        expect(nextGroupVisibility(colIds, [], [MASS], null))
          .toEqual({ show: [MASS], hide: [AMOUNT, VOLUME], direction: 'showing' });
      });
    });
  });
});
