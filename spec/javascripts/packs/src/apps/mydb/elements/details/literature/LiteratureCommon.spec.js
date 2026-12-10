/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import { Citation, literatureContent } from 'src/apps/mydb/elements/details/literature/LiteratureCommon';
import Literature from 'src/models/Literature';

configure({ adapter: new Adapter() });

// POST /api/v1/literatures takes ref.refs.bibtex as any String and stores it as it is.
describe('literatureContent with a stored BibTeX that cannot be parsed', () => {
  const literature = () => Object.assign(Literature.buildEmpty(), {
    id: 3, title: 'A Fine Reference', year: 2024, refs: { bibtex: 'not bibtex' },
  });

  it('gives the title as text', () => {
    expect(literatureContent(literature(), true)).toEqual('A Fine Reference');
  });

  it('renders the citation with its title', () => {
    const wrapper = shallow(<Citation literature={literature()} />);
    expect(wrapper.text()).toContain('A Fine Reference');
  });

  it('still formats a BibTeX that can be parsed', () => {
    const parsed = Object.assign(literature(), {
      refs: { bibtex: '@article{x, title={T}, author={Doe, J}, year={2020}}' },
    });
    expect(literatureContent(parsed, true)).toContain('Doe, J. (2020). T.');
  });
});
