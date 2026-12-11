import React from 'react';
import expect from 'expect';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ReactionDetailsPurification from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionDetailsPurification';
import Reaction from 'src/models/Reaction';

Enzyme.configure({ adapter: new Adapter() });

describe('ReactionDetailsPurification with incomplete records', () => {
  it('renders a reaction whose purification is null', () => {
    const reaction = Reaction.buildEmpty();
    reaction.purification = null;

    expect(() => shallow(<ReactionDetailsPurification reaction={reaction} />)).not.toThrow();
  });
});
