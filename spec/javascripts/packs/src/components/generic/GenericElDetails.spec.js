import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { GenInterface, GenToolbar } from 'chem-generic-ui';
// RootStore first to avoid the pre-existing circular-import crash through src/models/Component.js.
import 'src/stores/mobx/RootStore';
import GenericElDetails from 'src/components/generic/GenericElDetails';
import GenericElDetailsContainers from 'src/components/generic/GenericElDetailsContainers';
import GenericAttachments from 'src/components/generic/GenericAttachments';
import UIActions from 'src/stores/alt/actions/UIActions';
import UIStore from 'src/stores/alt/stores/UIStore';

Enzyme.configure({ adapter: new Adapter() });

describe('GenericElDetails', () => {
  let rerenderStub;
  let component;

  const genericEl = () => ({
    short_label: 'GE-1', properties: { layers: {} }, properties_release: {},
  });

  const mountWithModal = (showGenericWorkflow) => {
    sinon.stub(UIStore, 'getState').returns({ showGenericWorkflow });
    component = new GenericElDetails({ genericEl: genericEl() });
    component.setState = (partial, cb) => {
      Object.assign(component.state, partial);
      if (typeof cb === 'function') cb();
    };
  };

  beforeEach(() => {
    rerenderStub = sinon.stub(UIActions, 'rerenderGenericWorkflow');
  });

  afterEach(() => { sinon.restore(); });

  describe('.handleGenericElChanged()', () => {
    it('does not re-render the workflow while its modal is closed', () => {
      mountWithModal(false);
      const cb = sinon.spy();

      component.handleGenericElChanged(genericEl(), cb);

      expect(rerenderStub.called).toBe(false);
      expect(component.state.genericEl.changed).toBe(true);
      expect(cb.calledOnce).toBe(true);
    });

    it('re-renders the workflow with the edited element while its modal is open', () => {
      mountWithModal(true);
      const el = genericEl();

      component.handleGenericElChanged(el);

      expect(rerenderStub.calledOnce).toBe(true);
      expect(rerenderStub.firstCall.args[0]).toMatchObject({
        shortLabel: 'GE-1', properties: el.properties, toggle: false,
      });
    });
  });
  describe('read-only element', () => {
    // The tab content a detail method renders, shallow-wrapped so its children can be found.
    beforeEach(() => mountWithModal(false));

    const rendered = (canUpdate, method) => {
      const el = {
        ...genericEl(),
        id: 5,
        element_klass: { id: 1 },
        attachments: [],
        setUserLabels: () => {},
        can_update: canUpdate,
      };
      component.state.genericEl = el;
      // The properties item takes the element; the tab methods take their tab index.
      const arg = method === 'elementalPropertiesItem' ? el : 'tab';
      return shallow(<div>{component[method](arg)}</div>);
    };

    it('makes the form, the toolbar, the analyses and the attachments read-only, with no AI fill or revision restore', () => {
      const props = rendered(false, 'elementalPropertiesItem');
      expect(props.find(GenInterface).prop('editMode')).toBe(false);
      const toolbar = props.find(GenToolbar);
      expect(toolbar.prop('editMode')).toBe(false);
      expect(toolbar.prop('aiFeatures')).toBe(null);
      expect(toolbar.prop('onAiApply')).toBe(null);
      expect(toolbar.prop('fnRetrieve')).not.toBe(component.handleRetrieveRevision);

      expect(rendered(false, 'containersTab').find(GenericElDetailsContainers).prop('readOnly')).toBe(true);
      expect(rendered(false, 'attachmentsTab').find(GenericAttachments).prop('readOnly')).toBe(true);
    });

    it('keeps an editable element editable', () => {
      const props = rendered(true, 'elementalPropertiesItem');
      expect(props.find(GenInterface).prop('editMode')).toBe(undefined);
      const toolbar = props.find(GenToolbar);
      expect(toolbar.prop('editMode')).toBe(true);
      expect(toolbar.prop('onAiApply')).toBe(component.handleAiFilled);
      expect(toolbar.prop('fnRetrieve')).toBe(component.handleRetrieveRevision);

      expect(rendered(true, 'containersTab').find(GenericElDetailsContainers).prop('readOnly')).toBe(false);
      expect(rendered(true, 'attachmentsTab').find(GenericAttachments).prop('readOnly')).toBe(false);
    });
  });
});
