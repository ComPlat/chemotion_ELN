/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import TextTemplateActions from 'src/stores/alt/actions/TextTemplateActions';
import Screen from 'src/models/Screen';
import Wellplate from 'src/models/Wellplate';
import ScreenDetailsContainers from 'src/apps/mydb/elements/details/screens/analysesTab/ScreenDetailsContainers';
import WellplateDetailsContainers
  from 'src/apps/mydb/elements/details/wellplates/analysesTab/WellplateDetailsContainers';

Enzyme.configure({ adapter: new Adapter() });

// POST /screens and /wellplates store the root container as sent, so a container without children gives a root
// container without analyses container. The analyses tab shows no analyses and its add button.
describe('adding an analysis to an element whose root container has no children', () => {
  const rootWithoutChildren = () => ({ id: 7, container_type: 'root', description: '', children: [] });

  beforeEach(() => sinon.stub(TextTemplateActions, 'fetchTextTemplates'));
  afterEach(() => sinon.restore());

  it('adds an analysis to a screen', () => {
    const screen = Screen.buildEmpty();
    screen.container = rootWithoutChildren();
    const handleScreenChanged = sinon.spy();
    const tab = shallow(<ScreenDetailsContainers screen={screen} readOnly={false} handleScreenChanged={handleScreenChanged} />);
    tab.instance().handleAdd();
    expect(screen.container.children.map((c) => c.container_type)).toEqual(['analyses']);
    expect(screen.container.children[0].children.map((c) => c.container_type)).toEqual(['analysis']);
    expect(handleScreenChanged.calledOnce).toBe(true);
  });

  it('adds an analysis to a wellplate', () => {
    const wellplate = Wellplate.buildEmpty(1);
    wellplate.container = rootWithoutChildren();
    const setWellplate = sinon.spy();
    const tab = shallow(
      <WellplateDetailsContainers wellplate={wellplate} readOnly={false} setWellplate={setWellplate} handleWellplateChanged={() => {}} />
    );
    tab.instance().handleAdd();
    expect(wellplate.container.children.map((c) => c.container_type)).toEqual(['analyses']);
    expect(wellplate.container.children[0].children.map((c) => c.container_type)).toEqual(['analysis']);
    expect(setWellplate.calledOnce).toBe(true);
  });
});
