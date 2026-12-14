import expect from 'expect';
import { describe, it } from 'mocha';
import { asEditorValue } from 'src/components/userSettings/TextTemplates';

// POST and PUT /text_templates/personal store any hash as the template data; opening a template in the settings
// puts its ops into the editor.
describe('text template settings with template data of another shape', () => {
  [{ ops: {} }, { ops: 'text' }, { ops: 5 }].forEach((data) => {
    it(`opens a template whose data is ${JSON.stringify(data)} as an empty text`, () => {
      expect(asEditorValue(data).ops).toEqual([{ insert: '\n' }]);
    });
  });

  it('opens a template with its text and the format of its last line', () => {
    const data = { ops: [{ insert: 'a' }], lastLineFormat: { list: 'bullet' } };

    expect(asEditorValue(data).ops).toEqual([{ insert: 'a' }, { insert: '\n', attributes: { list: 'bullet' } }]);
  });
});
