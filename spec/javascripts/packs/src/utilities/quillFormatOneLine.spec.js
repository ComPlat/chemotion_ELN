import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { oneLineContent } from 'src/utilities/quillFormat';
import { AnalysesHeader } from 'src/apps/mydb/elements/details/samples/analysesTab/SampleDetailsContainersAux';
import Container from 'src/models/Container';
import Sample from 'src/models/Sample';

configure({ adapter: new Adapter() });

// The content of an analysis is stored as the API sent it (PUT /containers/:id takes any Hash): it may have no ops,
// or an op whose insert is an embed instead of text.
describe('quillFormat.oneLineContent', () => {
  it('joins the lines of a delta into one line', () => {
    expect(oneLineContent({ ops: [{ insert: '1H NMR\n' }, { insert: 'd 7.26', attributes: { bold: true } }] }))
      .toEqual({ ops: [{ insert: '1H NMR ' }, { insert: 'd 7.26', attributes: { bold: true } }] });
  });

  it('shortens each text to maxLength when given', () => {
    expect(oneLineContent({ ops: [{ insert: 'abcdef' }] }, 3).ops[0].insert).toEqual('abc...');
  });

  it('takes content without ops as empty text', () => {
    [undefined, null, {}, 'plain text', { ops: 'x' }].forEach((content) => {
      expect(oneLineContent(content)).toEqual({ ops: [{ insert: '' }] });
    });
  });

  it('takes an embed or a missing op as empty text', () => {
    expect(oneLineContent({ ops: [{ insert: { image: 'data:,' } }, null, { insert: 'x' }] }))
      .toEqual({ ops: [{ insert: '' }, { insert: '' }, { insert: 'x' }] });
  });
});

describe('sample AnalysesHeader with incomplete content', () => {
  [{}, { ops: [{ insert: { formula: 'x' } }] }].forEach((content) => {
    it(`renders the content ${JSON.stringify(content)}`, () => {
      const container = Container.buildEmpty();
      container.name = 'NMR';
      container.is_deleted = true; // as the existing header specs: no image preview to render
      container.extended_metadata.content = content;

      const wrapper = shallow(<AnalysesHeader container={container} sample={Sample.buildEmpty()} mode="edit" />);

      expect(wrapper.html()).toEqual(expect.stringContaining('NMR'));
    });
  });
});
