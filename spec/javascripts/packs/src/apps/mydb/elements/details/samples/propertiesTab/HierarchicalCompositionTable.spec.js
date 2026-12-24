import expect from 'expect';
import sinon from 'sinon';
import { buildCompositionColumnDefs, compositionNoRowsMessage } from 'src/apps/mydb/elements/details/samples/propertiesTab/HierarchicalCompositionTable';

// The components API takes molar_mass and weight_ratio_exp as numbers; a raw string like "12,5"
// is rejected there and the edit is lost.
describe('HierarchicalCompositionTable editable cells', () => {
  ['weight_ratio_exp', 'molar_mass'].forEach((field) => {
    describe(field, () => {
      const setValue = (newValue) => {
        const onFieldChange = sinon.spy();
        const column = buildCompositionColumnDefs(onFieldChange).find((c) => c.field === field);
        const accepted = column.valueSetter({ newValue, data: { index: 1 } });
        return { onFieldChange, accepted };
      };

      // ag-grid picks its number editor for numeric data; that <input type="number"> drops the
      // comma in an English browser, so "8,5" would arrive as 85.
      it('edits as text so a decimal comma reaches the parser', () => {
        const column = buildCompositionColumnDefs(() => {}).find((c) => c.field === field);
        expect(column.cellDataType).toBe(false);
        expect(column.cellEditor).toBe('agTextCellEditor');
      });

      it('passes a number typed with a decimal comma on as a number', () => {
        const { onFieldChange, accepted } = setValue('12,5');
        expect(onFieldChange.calledOnceWith(1, field, 12.5)).toBe(true);
        expect(accepted).toBe(true);
      });

      it('passes a cleared cell on as null', () => {
        const { onFieldChange } = setValue('  ');
        expect(onFieldChange.calledOnceWith(1, field, null)).toBe(true);
      });

      it('ignores text that is not a number and keeps the old value', () => {
        const { onFieldChange, accepted } = setValue('abc');
        expect(onFieldChange.called).toBe(false);
        expect(accepted).toBe(false);
      });
    });
  });
});

describe('HierarchicalCompositionTable empty message', () => {
  it('asks to create the sample while it is new', () => {
    expect(compositionNoRowsMessage(true)).toEqual('Create sample to generate the table.');
  });

  it('does not ask to create a sample that is already saved', () => {
    expect(compositionNoRowsMessage(false)).not.toMatch(/create sample/i);
  });
});
