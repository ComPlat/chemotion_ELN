import expect from 'expect';

import ResearchPlanDetailsFieldTableSchemasModal
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldTableSchemasModal';

// POST /research_plans/table_schemas stores any hash as the schema value, and the Save button stores the value of
// the open table field, which a plan saved through the API may hold without columns or rows.
describe('ResearchPlanDetailsFieldTableSchemasModal with a stored schema without columns or rows', () => {
  const { renderSchemaColumns, renderRows } = ResearchPlanDetailsFieldTableSchemasModal;

  [{}, { columns: null, rows: null }, { columns: {}, rows: {} }, { columns: [null], rows: 'x' }].forEach((value) => {
    it(`lists the schema ${JSON.stringify(value)}`, () => {
      const node = { data: { id: 1, name: 'schema', value } };

      expect(renderSchemaColumns(node)).toBe('');
      expect(renderRows(node)).toBe(0);
    });
  });

  it('lists a schema stored without value', () => {
    const node = { data: { id: 1, name: 'schema', value: null } };

    expect(renderSchemaColumns(node)).toBe('');
    expect(renderRows(node)).toBe(0);
  });

  it('lists a stored schema with its column names and row count', () => {
    const value = { columns: [{ headerName: 'a' }, { headerName: 'b' }], rows: [{}, {}, {}] };
    const node = { data: { id: 1, name: 'schema', value } };

    expect(renderSchemaColumns(node)).toBe('a, b');
    expect(renderRows(node)).toBe(3);
  });
});
