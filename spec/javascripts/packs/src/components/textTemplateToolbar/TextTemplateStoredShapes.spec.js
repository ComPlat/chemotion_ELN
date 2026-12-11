import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';

import TextTemplateToolbar from 'src/components/textTemplateToolbar/TextTemplateToolbar';
import ToolbarTemplateCreator from 'src/components/textTemplateToolbar/ToolbarTemplateCreator';
import TextTemplateIcon from 'src/apps/admin/textTemplates/TextTemplateIcon';
import TextTemplateStore from 'src/stores/alt/stores/TextTemplateStore';
import TextTemplateActions from 'src/stores/alt/actions/TextTemplateActions';

configure({ adapter: new Adapter() });

// PUT /text_templates/update stores any hash as the toolbar of an element type, and the personal template routes
// store any hash as a template's data.
describe('text templates stored with other shapes', () => {
  beforeEach(() => {
    sinon.stub(TextTemplateStore, 'getState').returns({ personalTemplates: [] });
    sinon.stub(TextTemplateStore, 'listen').returns(undefined);
    sinon.stub(TextTemplateStore, 'unlisten').returns(undefined);
    sinon.stub(TextTemplateActions, 'fetchPersonalTemplates').returns(undefined);
  });

  afterEach(() => {
    sinon.restore();
  });

  const toolbars = [
    { _toolbar: {} },
    { _toolbar: 'tmpl1' },
    { _toolbar: null },
    { _tt: null },
    { _tt: 'tmpl1' },
    { _tt: { tmpl1: true } },
  ];

  toolbars.forEach((template) => {
    it(`renders the toolbar of ${JSON.stringify(template)} without its entries`, () => {
      const wrapper = shallow(React.createElement(TextTemplateToolbar, {
        template,
        predefinedTemplates: { tmpl1: { name: 'tmpl1', data: {} } },
        applyTemplate: () => {},
      }));

      expect(wrapper.find('ToolbarIcon').length).toBe(0);
      expect(wrapper.find('ToolbarDropdown').length).toBe(0);
    });

    it(`opens the toolbar editor of ${JSON.stringify(template)}`, () => {
      const wrapper = shallow(React.createElement(ToolbarTemplateCreator, {
        template,
        templateOptions: ['tmpl1'],
        updateTextTemplates: () => {},
      }));

      expect(wrapper.instance().state.dropdownTemplates.find((d) => d.isTT).data).toEqual([]);
    });
  });

  [5, { ops: [] }, true].forEach((text) => {
    it(`shows the icon of a template whose button text is ${JSON.stringify(text)}`, () => {
      const wrapper = shallow(React.createElement(TextTemplateIcon, {
        template: { name: 'tmpl1', data: { text } },
      }));

      expect(wrapper.find('span').length).toBe(1);
    });
  });
});
