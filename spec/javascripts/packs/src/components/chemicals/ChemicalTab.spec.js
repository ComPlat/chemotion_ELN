import React from 'react';
import {
  Button, OverlayTrigger, Tab, Tabs
} from 'react-bootstrap';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
// RootStore first: ChemicalTab reaches src/models/Sample before src/models/Component, which trips
// the circular-import crash noted in MetadataFetcher.spec.js.
import 'src/stores/mobx/RootStore';
import ChemicalTab from 'src/components/chemicals/ChemicalTab';
import Sample from 'src/models/Sample';
import Chemical from 'src/models/Chemical';
import ChemicalFetcher from 'src/fetchers/ChemicalFetcher';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import AppModal from 'src/components/common/AppModal';
import SafetyPhrasesEditor, { SafetyPhrasesCopyButton } from 'src/components/chemicals/SafetyPhrasesEditor';
import CopyButton from 'src/components/common/CopyButton';

const createChemical = (chemicalData = [{}], cas = null) => {
  const chemical = new Chemical();
  chemical.chemical_data = chemicalData;
  chemical.cas = cas;
  return chemical;
};

configure({ adapter: new Adapter() });

const sample = Sample.buildEmpty(2);

describe('ChemicalTab basic rendering', () => {
  let wrapper = null;

  beforeEach(() => {
    wrapper = shallow(
      React.createElement(
        ChemicalTab,
        {
          sample,
          type: 'sample',
          saveInventory: false,
          setSaveInventory: sinon.spy(),
          handleUpdateSample: sinon.spy(),
          editChemical: sinon.spy(),
          key: 'ChemicalTab29',
        },
      )
    );
  });

  it('should render all tabs', () => {
    expect(wrapper.text()).toEqual(expect.stringContaining('Inventory Information'));
    expect(wrapper.text()).toEqual(expect.stringContaining('Safety'));
    expect(wrapper.text()).toEqual(expect.stringContaining('Location and Information'));
  });

  it('should render safety query button', () => {
    expect(wrapper.find('#submit-sds-btn')).toHaveLength(1);
  });

  it('should render choose vendor list', () => {
    expect(wrapper.find('[data-component="chooseVendor"]')).toHaveLength(1);
  });

  it('should render query-option list', () => {
    expect(wrapper.text()).toEqual(expect.stringContaining('Query SDS using'));
  });

  it('should render safety-sheet-language list', () => {
    expect(wrapper.text()).toEqual(expect.stringContaining('Choose Language of SDS'));
  });

  it('should enable clicking on query safety sheet button, if no safety sheet exists', () => {
    expect(wrapper.find('#submit-sds-btn').prop('disabled')).toBe(false);
  });
});

describe('ChemicalTab component', () => {
  const wrapper = shallow(
    React.createElement(
      ChemicalTab,
      {
        sample,
        type: 'sample',
        saveInventory: false,
        editChemical: sinon.spy(),
        setSaveInventory: sinon.spy(),
        handleUpdateSample: sinon.spy(),
        key: 'ChemicalTab29',
      }
    )
  );

  it('fetches chemical data on componentDidMount', () => {
    const fetchChemicalSpy = sinon.spy(ChemicalTab.prototype, 'fetchChemical');
    wrapper.instance().componentDidMount();
    expect(fetchChemicalSpy.calledOnce).toBe(true);
  });

  it('updates displayWell state on componentDidUpdate', () => {
    const updateDisplayWellSpy = sinon.spy(ChemicalTab.prototype, 'updateDisplayWell');
    wrapper.instance().componentDidUpdate({}, { chemical: null });
    expect(updateDisplayWellSpy.calledOnce).toBe(true);
  });

  it('calls querySafetySheets() when submit button is clicked', () => {
    const querySafetySheetsSpy = sinon.spy(wrapper.instance(), 'querySafetySheets');
    // The button refuses to search with an empty CAS, so give it one.
    const value = sinon.stub(wrapper.instance(), 'queryValueFor').returns('7732-18-5');
    wrapper.find('#submit-sds-btn').simulate('click');
    value.restore();
    expect(wrapper.find('.fa-spinner')).toHaveLength(1);
    expect(querySafetySheetsSpy.called).toBe(true);
  });

  describe('render component and update chemical object', () => {
    const stubMethod = (object, method, fakeImplementation) => {
      const originalMethod = object[method];
      return sinon.stub(object, method).callsFake((...args) => (args[0] !== null && args[0] !== undefined
        ? originalMethod(...args)
        : fakeImplementation(...args)));
    };

    beforeEach(() => {
      // Stub fetch
      sinon.stub(global, 'fetch').callsFake(() => Promise.resolve({
        json: () => Promise.resolve({ some: 'data' }),
      }));

      // Stub Object.values and Object.entries
      stubMethod(Object, 'values', () => ['default1']);
      stubMethod(Object, 'entries', () => ({ defaultKey1: 'defaultValue1', defaultKey2: 'defaultValue2' }));
    });

    afterEach(() => {
      sinon.restore();
    });

    const instance = wrapper.instance();

    it('update state of chemical object and assert functionality of handleFieldChanged function', () => {
      expect(wrapper.find('[name="chemicalStatus"]')).toHaveLength(1);

      // update state of chemical object
      const chemicalData = [{ status: 'Out of stock' }];
      // use chemical factory to create a new chemical object
      const newChemical = createChemical(chemicalData, '7681-82-5');
      instance.setState({ chemical: newChemical });
      expect(wrapper.state().chemical).toEqual(newChemical);

      const handleFieldChangedSpy = sinon.spy(instance, 'handleFieldChanged');
      // change the state of status key in chemical_data
      instance.handleFieldChanged('status', 'Available');

      // assert that the state of chemical object has been updated
      expect(wrapper.state().chemical.chemical_data[0].status).toEqual('Available');

      expect(handleFieldChangedSpy.calledWith('status', 'Available')).toBe(true);
    });

    it('renders safety sheets element and related elements if safety sheet exist ', () => {
      // update state of chemical object with safety sheets
      const chemicalData = [{
        safetySheetPath: [
          {
            '252549_8996a8681115b875_link': '/safety_sheets/merck/252549_web_8996a8681115b875.pdf'
          },
        ]
      }];

      // use chemical factory to create a new chemical object with safety sheets
      const newChemical = createChemical(chemicalData, '7681-82-5');
      instance.setState({ chemical: newChemical, displayWell: true });
      wrapper.update();
      expect(wrapper.instance().renderSafetySheets()).not.toBe(null);
    });

    it('Simulate clicking on the modal close button ', () => {
      const closePropertiesModalSpy = sinon.spy(instance, 'closePropertiesModal');
      wrapper.find(AppModal).prop('onHide')();
      expect(closePropertiesModalSpy.called).toBe(true);
      closePropertiesModalSpy.restore();
    });

    it('should call setState with expected arguments in closePropertiesModal()', () => {
      const setStateStub = sinon.stub(ChemicalTab.prototype, 'setState');
      const chemicalTabInstance = new ChemicalTab();

      chemicalTabInstance.closePropertiesModal();
      sinon.assert.calledOnce(setStateStub);
      sinon.assert.calledWith(setStateStub, {
        viewChemicalPropertiesModal: false,
        viewPropertiesForSheet: ''
      });
      setStateStub.restore();
    });

    const savedSheets = (count) => Array.from({ length: count }, (_, i) => ({
      [`25254${i}_8996a8681115b87${i}_link`]: `/safety_sheets/merck/25254${i}_web_8996a8681115b87${i}.pdf`
    }));

    it('keeps the SDS search enabled once sheets are already saved', () => {
      const newChemical = createChemical([{ safetySheetPath: savedSheets(1) }], '7681-82-5');
      instance.setState({ chemical: newChemical, displayWell: true });
      wrapper.update();

      expect(wrapper.find('#submit-sds-btn')).toHaveLength(1);
      expect(wrapper.find('#submit-sds-btn').prop('disabled')).toBe(false);
    });

    it('keeps the SDS search enabled at the saved-sheet limit', () => {
      const newChemical = createChemical([{ safetySheetPath: savedSheets(5) }], '7681-82-5');
      instance.setState({ chemical: newChemical, displayWell: true });
      wrapper.update();

      expect(instance.atSavedSdsLimit()).toBe(true);
      expect(wrapper.find('#submit-sds-btn').prop('disabled')).toBe(false);
    });

    it('reports the limit instead of saving a sixth sheet', () => {
      const newChemical = createChemical([{ safetySheetPath: savedSheets(5) }], '7681-82-5');
      instance.setState({ chemical: newChemical, displayWell: true });
      // Stubbed, not spied: the real one needs the notifications context.
      const notify = sinon.stub(instance, 'notifySavedSdsLimit');
      const browser = sinon.spy(instance, 'fetchSdsInBrowser');
      const server = sinon.spy(instance, 'fetchSdsOnServer');

      return instance
        .saveSdsViaRoutes(['browser', 'server'], { productNumber: '1', sdsLink: 'x', vendor: 'Merck' }, 'merck')
        .then(() => {
          expect(notify.called).toBe(true);
          expect(browser.called).toBe(false);
          expect(server.called).toBe(false);
          notify.restore();
          browser.restore();
          server.restore();
        });
    });

    it('starts every sheet section open and folds it on toggle', () => {
      ['sdsVendors', 'catalogueVendors', 'searchResults', 'savedSds'].forEach((id) => {
        expect(instance.isSectionOpen(id)).toBe(true);
        instance.toggleSection(id);
        expect(instance.isSectionOpen(id)).toBe(false);
        instance.toggleSection(id);
        expect(instance.isSectionOpen(id)).toBe(true);
      });
    });

    it('folds one section without folding the others', () => {
      instance.toggleSection('savedSds');
      expect(instance.isSectionOpen('savedSds')).toBe(false);
      expect(instance.isSectionOpen('searchResults')).toBe(true);
      instance.toggleSection('savedSds');
    });

    describe('vendorFromDocument', () => {
      it('reads the vendor out of a stored sheet path', () => {
        expect(ChemicalTab.vendorFromDocument({
          '252549_8996a8681115b875_link': '/safety_sheets/merck/252549_web_8996a8681115b875.pdf'
        })).toEqual('merck');
      });

      it('falls back to the link key for a search result', () => {
        expect(ChemicalTab.vendorFromDocument({
          merck_link: 'https://www.sigmaaldrich.com/DE/en/sds/sigald/179124'
        })).toEqual('merck');
        expect(ChemicalTab.vendorFromDocument({
          fisher_link: 'https://www.fishersci.com/store/msds?partNumber=AC327840025'
        })).toEqual('fisher');
      });

      it('yields nothing rather than throwing on an unusable document', () => {
        expect(ChemicalTab.vendorFromDocument({})).toEqual('');
        expect(ChemicalTab.vendorFromDocument(undefined)).toEqual('');
      });
    });

    it('removes a search result without throwing on its vendor URL', () => {
      const found = {
        merck_link: 'https://www.sigmaaldrich.com/DE/en/sds/sigald/179124',
        merck_product_number: '179124'
      };
      instance.setState({
        chemical: createChemical([{ safetySheetPath: [] }], '7681-82-5'),
        searchResults: [found],
        displayWell: true
      });

      expect(() => instance.handleRemove(0, found)).not.toThrow();
      expect(wrapper.state().searchResults).toEqual([]);
    });

    describe('empty query values', () => {
      // Stubbed rather than spied: the real one needs the notifications context.
      const withNotifications = () => sinon.stub(instance, 'notifyMissingQueryValue');

      it('reads the value the chosen option searches on', () => {
        instance.setState({
          chemical: createChemical([{ product_number: '179124' }], '7681-82-5')
        });
        expect(instance.queryValueFor('Product Number')).toEqual('179124');
        expect(instance.queryValueFor('CAS')).toEqual('');
      });

      it('notifies and sends no request when the option has no value', () => {
        const add = withNotifications();
        const fetchSpy = sinon.stub(ChemicalFetcher, 'fetchSafetySheets').resolves('{}');
        instance.setState({
          chemical: createChemical([{}], null),
          queryOption: 'Product Number'
        });

        instance.querySafetySheets();

        expect(add.called).toBe(true);
        expect(fetchSpy.called).toBe(false);
        expect(wrapper.state().loadingQuerySafetySheets).toBe(false);
        add.restore();
        fetchSpy.restore();
      });

      it('names the option that has nothing to search with', () => {
        const add = withNotifications();
        const fetchSpy = sinon.stub(ChemicalFetcher, 'fetchSafetySheets').resolves('{}');
        instance.setState({ chemical: createChemical([{}], null), queryOption: 'CAS' });

        instance.querySafetySheets();

        expect(add.firstCall.args[0]).toEqual('CAS');
        expect(fetchSpy.called).toBe(false);
        add.restore();
        fetchSpy.restore();
      });
    });

    describe('safety phrases section', () => {
      it('counts an absent or wholly empty set as empty', () => {
        instance.setState({ chemical: createChemical([{}], '7681-82-5') });
        expect(instance.safetyPhrasesEmpty()).toBe(true);

        instance.setState({
          chemical: createChemical([{ safetyPhrases: { h_statements: {}, p_statements: {}, pictograms: [] } }])
        });
        expect(instance.safetyPhrasesEmpty()).toBe(true);
      });

      it('is not empty once any one of the three carries a value', () => {
        instance.setState({
          chemical: createChemical([{ safetyPhrases: { h_statements: { H200: 'x' } } }])
        });
        expect(instance.safetyPhrasesEmpty()).toBe(false);

        instance.setState({
          chemical: createChemical([{ safetyPhrases: { pictograms: ['GHS02'] } }])
        });
        expect(instance.safetyPhrasesEmpty()).toBe(false);
      });

      it('starts folded when empty and open when populated', () => {
        instance.setState({ chemical: createChemical([{}], '7681-82-5') });
        expect(instance.isSectionOpen('safetyPhrases', !instance.safetyPhrasesEmpty())).toBe(false);

        instance.setState({
          chemical: createChemical([{ safetyPhrases: { pictograms: ['GHS02'] } }])
        });
        expect(instance.isSectionOpen('safetyPhrases', !instance.safetyPhrasesEmpty())).toBe(true);
      });

      it('still opens on an explicit toggle while empty', () => {
        instance.setState({ chemical: createChemical([{}], '7681-82-5'), collapsedSections: {} });
        instance.toggleSection('safetyPhrases', false);
        expect(instance.isSectionOpen('safetyPhrases', false)).toBe(true);
        instance.setState({ collapsedSections: {} });
      });
    });

    describe('product number search', () => {
      // PubChem is reached by the molecule, so the sample needs an identifier of its own.
      before(() => { sample.xref = { ...sample.xref, cas: '7732-18-5' }; });
      after(() => { delete sample.xref.cas; });

      const searchWith = (vendorValue) => {
        const fetchSpy = sinon.stub(ChemicalFetcher, 'fetchSafetySheets').resolves('{}');
        instance.setState({
          vendorValue,
          queryOption: 'Product Number',
          chemical: createChemical([{ product_number: '179124' }], '7681-82-5')
        });
        instance.querySafetySheets();
        const args = fetchSpy.firstCall?.args?.[0];
        fetchSpy.restore();
        return args;
      };

      it('goes to the vendor lookup for every vendor option, not just Sigma', () => {
        ['Merck', 'Thermofisher', 'All'].forEach((vendorValue) => {
          const args = searchWith(vendorValue);
          expect(args).not.toBeUndefined();
          expect(args.vendor).toEqual(vendorValue);
          expect(args.productNumber).toEqual('179124');
        });
      });

      it('sends the molecule identifier, since PubChem is reached by the molecule', () => {
        const args = searchWith('All');
        expect(args.string).toEqual('7732-18-5');
      });

      it('carries no product number for the other options', () => {
        const fetchSpy = sinon.stub(ChemicalFetcher, 'fetchSafetySheets').resolves('{}');
        instance.setState({ vendorValue: 'All', queryOption: 'CAS' });
        const value = sinon.stub(instance, 'queryValueFor').returns('7732-18-5');
        instance.querySafetySheets();
        expect(fetchSpy.firstCall.args[0].productNumber).toBeNull();
        value.restore();
        fetchSpy.restore();
      });
    });

    describe('copyProductNumber', () => {
      it('marks the badge copied, then lets it settle back', () => {
        const clock = sinon.useFakeTimers();
        const write = sinon.stub().resolves();
        global.navigator.clipboard = { writeText: write };

        return instance.copyProductNumber('179124').then(() => {
          expect(write.calledWith('179124')).toBe(true);
          expect(wrapper.state().copyFeedback).toEqual({ value: '179124', ok: true });
          clock.tick(2000);
          expect(wrapper.state().copyFeedback).toBeNull();
          clock.restore();
        });
      });

      it('shows a failed copy on the badge and raises no notification', () => {
        const notify = sinon.stub(instance, 'notify');
        global.navigator.clipboard = undefined;

        return instance.copyProductNumber('179124').then(() => {
          expect(wrapper.state().copyFeedback).toEqual({ value: '179124', ok: false });
          expect(notify.called).toBe(false);
          notify.restore();
          instance.setState({ copyFeedback: null });
        });
      });

      it('renders its tooltip into the body, clear of the scrolling list', () => {
        const group = {
          vendor: 'Sigma-Aldrich',
          products: [{ merck_link: 'x', merck_product_number: '179124' }]
        };
        instance.setState({ expandedProducts: {}, copyFeedback: null });

        const trigger = shallow(instance.renderVendorProducts(group)).find(OverlayTrigger).first();
        expect(trigger.prop('container')()).toBe(document.body);
        expect(trigger.prop('overlay').props.children).toEqual(expect.stringContaining('Click to copy'));
      });

      it('keeps saying what a click does, copied or not', () => {
        expect(ChemicalTab.copyTooltip('Sigma-Aldrich'))
          .toEqual('Sigma-Aldrich catalogue number. Click to copy.');
        expect(ChemicalTab.copyTooltip(null)).toEqual('Product listing. Click to copy.');
      });
    });

    describe('the empty state and vendor messages', () => {
      const emptyChemical = () => createChemical([{ safetySheetPath: [] }], '7681-82-5');

      it('stays quiet while vendor groups are on screen', () => {
        instance.setState({
          chemical: emptyChemical(),
          displayWell: true,
          searchResults: [],
          vendorOverview: { sds_vendors: [{ vendor: 'Sigma-Aldrich', products: [] }], catalogue_vendors: [] }
        });
        expect(instance.renderSafetySheets().props['data-empty']).toBeUndefined();
      });

      it('reports no sheets when there is genuinely nothing', () => {
        instance.setState({
          chemical: emptyChemical(), displayWell: true, searchResults: [], vendorOverview: null
        });
        expect(instance.renderSafetySheets().props['data-empty']).toEqual('true');
      });

      it('shows an all-vendors miss as the same line, not a red warning', () => {
        instance.setState({
          chemical: emptyChemical(),
          displayWell: true,
          searchResults: ['No safety data sheet found from any vendor'],
          vendorOverview: null,
          warningMessage: ''
        });
        const text = shallow(instance.renderSafetySheets()).text();
        expect(text).toEqual(expect.stringContaining('No safety data sheet found from any vendor'));
        expect(wrapper.state().warningMessage).toEqual('');
        instance.setState({ searchResults: [] });
      });

      it('renders a vendor message as a line, not a sheet row', () => {
        instance.setState({
          chemical: emptyChemical(),
          displayWell: true,
          searchResults: ['No safety data sheet found from Sigma-Aldrich'],
          vendorOverview: null
        });
        const text = shallow(instance.renderSafetySheets()).text();
        expect(text).toEqual(expect.stringContaining('No safety data sheet found from Sigma-Aldrich'));
        instance.setState({ searchResults: [] });
      });
    });

    describe('section counters', () => {
      const headerOf = (args) => shallow(instance.sectionHeader('anId', 'A title', args));

      it('explains a counter on hover when it has something to explain', () => {
        const header = headerOf({ meta: '2 of 5', metaTooltip: 'A sample holds at most 5.' });
        const tip = header.find(OverlayTrigger);
        expect(tip).toHaveLength(1);
        expect(tip.prop('overlay').props.children).toEqual('A sample holds at most 5.');
      });

      it('shows a bare counter when there is nothing to explain', () => {
        expect(headerOf({ meta: '2 of 5' }).find(OverlayTrigger)).toHaveLength(0);
        expect(headerOf({ meta: '2 of 5' }).text()).toEqual(expect.stringContaining('2 of 5'));
      });

      it('renders no counter at all without one', () => {
        expect(headerOf({}).find('span')).toHaveLength(0);
      });
    });

    describe('which save buttons look saved', () => {
      const row = (productNumber) => ({
        fisher_link: `https://www.fishersci.com/msds?partNumber=${productNumber}`,
        fisher_product_number: productNumber,
        save_modes: ['server', 'browser']
      });

      const isDisabled = (sdsInfo) => shallow(instance.saveSafetySheetsButton(sdsInfo))
        .find(Button).prop('disabled');

      beforeEach(() => {
        instance.setState({
          chemical: createChemical([{
            safetySheetPath: [{
              AC158190025_f7aaa63e3029e8ed_link: '/safety_sheets/fisher/AC158190025_f7aaa63e3029e8ed.pdf'
            }]
          }], '7681-82-5')
        });
      });

      const savedRow = {
        AC158190025_f7aaa63e3029e8ed_link: '/safety_sheets/fisher/AC158190025_f7aaa63e3029e8ed.pdf'
      };

      it('marks the row whose sheet is saved', () => {
        expect(isDisabled(row('AC158190025'))).toBe(true);
      });

      it('leaves another product from the same vendor available', () => {
        expect(isDisabled(row('AC133710010'))).toBe(false);
      });

      it('marks a saved sheet row, which carries no product number', () => {
        expect(isDisabled(savedRow)).toBe(true);
        expect(instance.checkMarkButton(savedRow)).not.toBeNull();
      });

      it('shows no check mark on a row that is not saved', () => {
        expect(instance.checkMarkButton(row('AC133710010'))).toBeNull();
      });
    });

    it('stops trying routes once the server gives a final refusal', () => {
      const notify = sinon.stub(instance, 'notify');
      const browser = sinon.stub(instance, 'fetchSdsInBrowser').resolves();
      const refusal = Object.assign(new Error('already held'), { final: true });
      const server = sinon.stub(instance, 'fetchSdsOnServer').rejects(refusal);
      instance.setState({ chemical: createChemical([{ safetySheetPath: [] }], '7681-82-5') });

      return instance
        .saveSdsViaRoutes(['server', 'browser'], { productNumber: '1', sdsLink: 'x', vendor: 'Fisher' }, 'fisher')
        .then(() => {
          expect(server.called).toBe(true);
          expect(browser.called).toBe(false);
          expect(notify.firstCall.args[0].message).toEqual(expect.stringContaining('already held'));
          [notify, browser, server].forEach((stub) => stub.restore());
        });
    });

    it('still falls through when the failure is not final', () => {
      const notify = sinon.stub(instance, 'notify');
      const browser = sinon.stub(instance, 'fetchSdsInBrowser').resolves();
      const server = sinon.stub(instance, 'fetchSdsOnServer').rejects(new Error('vendor timed out'));
      instance.setState({ chemical: createChemical([{ safetySheetPath: [] }], '7681-82-5') });

      return instance
        .saveSdsViaRoutes(['server', 'browser'], { productNumber: '1', sdsLink: 'x', vendor: 'Fisher' }, 'fisher')
        .then(() => {
          expect(browser.called).toBe(true);
          [notify, browser, server].forEach((stub) => stub.restore());
        });
    });

    describe('what a failed save tells the user', () => {
      const saveWith = (error) => {
        const notify = sinon.stub(instance, 'notify');
        sinon.stub(instance, 'fetchSdsOnServer').rejects(error);
        instance.setState({ chemical: createChemical([{ safetySheetPath: [] }], '7681-82-5') });

        return instance
          .saveSdsViaRoutes(['server'], { productNumber: '1', sdsLink: 'x', vendor: 'Fisher' }, 'fisher')
          .then(() => {
            const payload = notify.firstCall.args[0];
            sinon.restore();
            return payload;
          });
      };

      it('gives the reason alone when the sheet was refused', () => {
        const refusal = Object.assign(new Error('It is the same document as AC172380250.'), { final: true });
        return saveWith(refusal).then((payload) => {
          expect(payload.message).toEqual('It is the same document as AC172380250.');
          expect(payload.message).not.toEqual(expect.stringContaining('Upload SDS'));
        });
      });

      it('still points at a manual upload when the vendor could not be reached', () => {
        return saveWith(new Error('the vendor timed out')).then((payload) => {
          expect(payload.message).toEqual(expect.stringContaining('Upload SDS'));
        });
      });
    });

    it('stays below the limit for four saved sheets', () => {
      const newChemical = createChemical([{ safetySheetPath: savedSheets(4) }], '7681-82-5');
      instance.setState({ chemical: newChemical, displayWell: true });
      expect(instance.atSavedSdsLimit()).toBe(false);
    });

    it('leaves the extract button disabled for a sheet that is not saved yet', () => {
      const button = shallow(
        <div>{wrapper.instance().renderSdsExtraction('https://vendor.example/sheet.pdf')}</div>
      ).find('#extract-sds');
      expect(button.prop('disabled')).toBe(true);
    });

    it('calls renderSafetySheets() when query safety sheets button is clicked', () => {
      const renderSafetySheetsSpy = sinon.spy(wrapper.instance(), 'renderSafetySheets');
      const value = sinon.stub(wrapper.instance(), 'queryValueFor').returns('7732-18-5');
      wrapper.find('#submit-sds-btn').simulate('click');
      value.restore();
      expect(renderSafetySheetsSpy.called).toBe(true);
      renderSafetySheetsSpy.restore();
    });

    it('calls renderChildElements() when query safety sheets button is clicked', () => {
      const renderChildElementsSpy = sinon.spy(wrapper.instance(), 'renderChildElements');
      const value = sinon.stub(wrapper.instance(), 'queryValueFor').returns('7732-18-5');
      wrapper.find('#submit-sds-btn').simulate('click');
      value.restore();
      expect(renderChildElementsSpy.called).toBe(true);
      renderChildElementsSpy.restore();
    });

    it('sends the saved sheet path to the extractor and stores what came back', async () => {
      const sheetPath = '/safety_sheets/merck/252549_web_c0161049cda26386.pdf';
      const extracted = {
        safetyPhrases: { h_statements: { H225: ' x' }, p_statements: {}, pictograms: [] },
        properties: { flash_point: '4 °C', form: 'liquid' },
        diagnostics: { notes: [], errors: [] }
      };
      const fetcherStub = sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted);
      instance.setState({ chemical: createChemical([{ safetySheetPath: [{ merck_link: sheetPath }] }]) });

      await instance.extractFromSheet(sheetPath);

      expect(fetcherStub.calledWith(sheetPath)).toBe(true);
      expect(instance.state.chemical.chemical_data[0].sdsExtractedProperties)
        .toEqual({ [sheetPath]: extracted.properties });
      expect(instance.extractedPropertiesFor(sheetPath)).toEqual(extracted.properties);
      expect(instance.state.chemical.chemical_data[0].safetyPhrases).toEqual(extracted.safetyPhrases);
      fetcherStub.restore();
    });

    it('reports the reason when the sheet yields nothing', async () => {
      const sheetPath = '/safety_sheets/merck/empty_0000000000000000.pdf';
      const fetcherStub = sinon.stub(ChemicalFetcher, 'extractFromSds').resolves({
        safetyPhrases: { h_statements: {}, p_statements: {}, pictograms: [] },
        properties: {},
        diagnostics: { notes: [], errors: ['ghostscript produced no text'] }
      });

      await instance.extractFromSheet(sheetPath);

      expect(instance.state.warningMessage)
        .toBe('Nothing could be read from this sheet: ghostscript produced no text');
      fetcherStub.restore();
    });

    it('calls textInput() when field input is changed', () => {
      const data = { parameter: 'Merck' };
      const label = 'Vendor';
      const parameter = 'vendor';

      // Call the textInput function with the props
      const textInputSpy = sinon.spy(instance, 'textInput');
      instance.textInput(data, label, parameter);
      expect(textInputSpy.calledWith(data, label, parameter)).toBe(true);
      textInputSpy.restore();
    });

    it('calls handleRemove when removeButton is clicked', () => {
      const handleRemoveSpy = sinon.spy(instance, 'handleRemove');
      const document = { '252549_4c82b57ffb46b49b_link': '/safety_sheets/merck/252549_web_4c82b57ffb46b49b.pdf' };
      const index = 0;
      instance.handleRemove(index, document);
      expect(handleRemoveSpy.called).toBe(true);
      handleRemoveSpy.restore();
    });

    it('renders the SafetyPhrasesEditor with chemical safetyPhrases data', () => {
      const chemicalData = [{
        safetySheetPath: [
          {
            '252549_4c82b57ffb46b49b_link': '/safety_sheets/merck/252549_web_4c82b57ffb46b49b.pdf'
          }
        ],
        safetyPhrases: {
          h_statements: {
            H315: ' Causes skin irritation',
            H319: ' Causes serious eye irritation'
          },
          p_statements: {
            P264: ' Wash skin thoroughly after handling',
            P280: ' Wear protective gloves/protective clothing/eye protection/face protection'
          },
          pictograms: ['GHS07']
        }
      }];

      const newChemical = createChemical(chemicalData, '7681-82-5');
      instance.setState({ chemical: newChemical, displayWell: true });
      wrapper.update();

      // The editor now sits inside the collapsible section wrapper.
      const editor = shallow(instance.renderSafetyPhrases()).find(SafetyPhrasesEditor);
      expect(editor).toHaveLength(1);
      expect(editor.prop('value')).toEqual(chemicalData[0].safetyPhrases);
      expect(typeof editor.prop('onChange')).toBe('function');
    });

    it('handleSafetyPhrasesChange persists into chemical_data via handleFieldChanged', () => {
      const chemicalData = [{}];
      const newChemical = createChemical(chemicalData, '7681-82-5');
      instance.setState({ chemical: newChemical });

      const handleFieldChangedSpy = sinon.spy(instance, 'handleFieldChanged');
      const next = { h_statements: { H200: ' Unstable explosive' }, p_statements: {}, pictograms: [] };
      instance.handleSafetyPhrasesChange(next);

      expect(handleFieldChangedSpy.calledWith('safetyPhrases', next)).toBe(true);
      expect(wrapper.state().chemical.chemical_data[0].safetyPhrases).toEqual(next);
      handleFieldChangedSpy.restore();
    });

    it('should call saveSafetySheetsButton with expected arguments', () => {
      const saveSafetySheetsButtonSpy = sinon.spy(instance, 'saveSafetySheetsButton');
      const sdsInfo = {
        alfa_link: 'https://example.com/alfa',
        alfa_product_number: '123',
        alfa_product_link: 'https://example.com/alfa-product',
      };
      const index = 0;

      instance.saveSafetySheetsButton(sdsInfo, index);
      expect(saveSafetySheetsButtonSpy.called).toBe(true);

      sinon.assert.calledOnce(saveSafetySheetsButtonSpy);
      saveSafetySheetsButtonSpy.restore();
    });

    it('should call fetchSdsOnServer with expected arguments', () => {
      const fetchSdsOnServerSpy = sinon.spy(instance, 'fetchSdsOnServer');
      const productInfo = {
        vendor: 'Merck',
        sdsLink: 'https://example.com/merck',
        productNumber: '123',
        productLink: 'https://example.com/merck-product',
      };

      instance.fetchSdsOnServer(productInfo)?.catch(() => {});
      expect(fetchSdsOnServerSpy.called).toBe(true);

      sinon.assert.calledOnce(fetchSdsOnServerSpy);
      fetchSdsOnServerSpy.restore();
    });

    it('should render renderWarningMessage when warningMessage state is updated', () => {
      instance.setState({ warningMessage: 'This is a warning message' });
      const renderWarningMessageSpy = sinon.spy(instance, 'renderWarningMessage');
      instance.renderWarningMessage();
      expect(renderWarningMessageSpy.called).toBe(true);

      sinon.assert.calledOnce(renderWarningMessageSpy);
      renderWarningMessageSpy.restore();
    });
  });
});

describe('Manual SDS attachment functionality', () => {
  let wrapper;
  let instance;
  let saveManualAttachedSafetySheetStub;

  beforeEach(() => {
    // Create a sample with needed properties
    const testSample = Sample.buildEmpty(2);
    testSample.xref = { cas: '123-45-6' };
    testSample.molecule_name_hash = { mid: 'test-mid' };
    testSample.showedName = () => 'Test Sample';
    testSample.xref = { cas: '123-45-6' };
    testSample.molecule_name_hash = { mid: 'test-mid' };
    testSample.showedName = () => 'Test Sample';
    testSample.xref = { cas: '123-45-6' };
    testSample.molecule_name_hash = { mid: 'test-mid' };
    testSample.showedName = () => 'Test Sample';

    // Stub the ChemicalFetcher.saveManualAttachedSafetySheet method
    saveManualAttachedSafetySheetStub = sinon.stub(ChemicalFetcher, 'saveManualAttachedSafetySheet').resolves({
      _chemical_data: [{
        safetySheetPath: [
          {
            '12345_8902a0447f1e77e2_link': '/safety_sheets/testVendor/12345_8902a0447f1e77e2.pdf'
          }
        ]
      }]
    });

    // Also stub fetchChemical to prevent side effects
    sinon.stub(ChemicalFetcher, 'fetchChemical').resolves({
      _chemical_data: [{
        safetySheetPath: [
          {
            '12345_8902a0447f1e77e2_link': '/safety_sheets/testVendor/12345_8902a0447f1e77e2.pdf'
          }
        ]
      }]
    });

    wrapper = shallow(
      React.createElement(
        ChemicalTab,
        {
          sample: testSample,
          type: 'sample',
          saveInventory: false,
          setSaveInventory: sinon.spy(),
          handleUpdateSample: sinon.spy(),
          editChemical: sinon.spy(),
          key: 'ChemicalTabTest',
        },
      )
    );

    instance = wrapper.instance();

    // Spy on methods to track calls
    sinon.spy(instance, 'setState');
    sinon.spy(instance, 'renderSafetySheets');
    sinon.spy(instance, 'renderChildElements');
  });

  afterEach(() => {
    sinon.restore();
  });

  it('should update state and render safety sheets after manual SDS attachment', async () => {
    // Initialize chemical data
    instance.setState({
      chemical: new Chemical({
        _chemical_data: [{}]
      })
    });

    const attachmentData = {
      productNumber: '12345',
      vendorName: 'testVendor',
      attachedFile: new File(['test'], 'test.pdf'),
      productLink: 'http://test.com',
      safetySheetLink: 'http://test.com/sds'
    };

    await instance.handleAttachmentSubmit(attachmentData);

    // Verify that the stub was called
    expect(saveManualAttachedSafetySheetStub.called).toBe(true);
    expect(wrapper.state('chemical')).toBeDefined();
    expect(wrapper.state('showModal')).toBe(false);
  });

  it(`should immediately render updated safety sheets after
  manual SDS attachment without requiring a page refresh`, async () => {
    // Initialize chemical data
    instance.setState({
      chemical: new Chemical({
        _chemical_data: [{}]
      })
    });

    const attachmentData = {
      productNumber: '12345',
      vendorName: 'testVendor',
      attachedFile: new File(['test'], 'test.pdf'),
      productLink: 'http://test.com',
      safetySheetLink: 'http://test.com/sds'
    };

    await instance.handleAttachmentSubmit(attachmentData);

    // Verify that the stub was called with the correct data
    expect(saveManualAttachedSafetySheetStub.calledOnce).toBe(true);
    expect(saveManualAttachedSafetySheetStub.firstCall.args[0]).toBeTruthy();

    // Ensure the well is displayed and the sheet list renders
    instance.setState({ displayWell: true });
    wrapper.update();
    expect(wrapper.instance().renderSafetySheets()).not.toBe(null);
  });
});

describe('ChemicalTab extraction from a saved sheet', () => {
  const sheetPath = '/safety_sheets/merck/252549_c0161049cda26386.pdf';
  let instance;
  let freshSample;
  let handleUpdateSample;
  let notify;

  const mount = (props = {}) => {
    freshSample = Sample.buildEmpty(2);
    handleUpdateSample = sinon.spy();
    instance = shallow(
      React.createElement(ChemicalTab, {
        sample: freshSample,
        type: 'sample',
        saveInventory: false,
        editChemical: sinon.spy(),
        setSaveInventory: sinon.spy(),
        handleUpdateSample,
        ...props,
      })
    ).instance();
    notify = sinon.stub(instance, 'notify');
    instance.setState({ chemical: createChemical([{ safetySheetPath: [{ merck_link: sheetPath }] }]) });
  };
  const extracted = (overrides = {}) => ({
    safetyPhrases: { h_statements: { H225: ' Highly flammable' }, p_statements: { P210: ' Keep away' }, pictograms: [] },
    properties: {},
    diagnostics: { notes: [], errors: [], phrases: { source: 'codes' } },
    ...overrides,
  });

  beforeEach(() => {
    sinon.stub(ChemicalFetcher, 'fetchChemical').resolves(createChemical());
    sinon.stub(ElementActions, 'updateSample');
    mount();
  });

  afterEach(() => { sinon.restore(); });

  it('maps ranges, negative values and conditions onto the sample', async () => {
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted({
      properties: {
        melting_point: '-98 °C', boiling_point: '64 - 65 °C (1013 hPa)', flash_point: '9.7 °C (closed cup)',
        density: '0.791 g/cm3 (25 °C)', form: 'liquid', color: 'colourless',
      },
    }));

    await instance.extractFromSheet(sheetPath);

    expect(freshSample.melting_point_lowerbound).toEqual(-98);
    expect(freshSample.melting_point_display).toEqual('-98');
    expect(freshSample.boiling_point_lowerbound).toEqual(64);
    expect(freshSample.boiling_point_upperbound).toEqual(65);
    expect(freshSample.xref.flash_point).toEqual({ unit: '°C', value: 9.7 });
    expect(freshSample.density).toEqual(0.791);
    expect(freshSample.xref.form).toEqual('liquid');
    expect(handleUpdateSample.calledOnceWith(freshSample)).toBe(true);
  });

  it('leaves a field alone when the sheet gives it in a unit the field cannot hold', async () => {
    freshSample.updateRange('boiling_point', 100, 100);
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted({
      properties: { boiling_point: '147 °F', density: '791 kg/m3' },
    }));

    await instance.extractFromSheet(sheetPath);

    expect(freshSample.boiling_point_lowerbound).toEqual(100);
    expect(freshSample.density).toEqual(0);
    expect(handleUpdateSample.called).toBe(false);
    expect(notify.firstCall.args[0].message).toEqual(expect.stringContaining('boiling point, density'));
  });

  it('says when sheet phrases replace phrases the chemical already held', async () => {
    instance.handleFieldChanged('safetyPhrases', { h_statements: { H302: ' x' }, p_statements: {}, pictograms: [] });
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted());

    await instance.extractFromSheet(sheetPath);

    expect(instance.state.chemical.chemical_data[0].safetyPhrases.h_statements).toEqual({ H225: ' Highly flammable' });
    const payload = notify.firstCall.args[0];
    expect(payload.level).toEqual('success');
    expect(payload.message).toEqual(expect.stringContaining('2 H and P phrases replaced the previous ones'));
  });

  it('flags phrases that were matched from the statement wording', async () => {
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted({
      diagnostics: {
        notes: [], errors: [], phrases: { source: 'wording', unmatched_statements: ['Keep cool.'] },
      },
    }));

    await instance.extractFromSheet(sheetPath);

    const payload = notify.firstCall.args[0];
    expect(payload.level).toEqual('warning');
    expect(payload.message).toEqual(expect.stringContaining('matched from the statement wording'));
    expect(payload.message).toEqual(expect.stringContaining('1 statements matched no known phrase'));
  });

  it('keeps the existing phrases when the sheet yields only properties', async () => {
    const own = { h_statements: { H302: ' x' }, p_statements: {}, pictograms: [] };
    instance.handleFieldChanged('safetyPhrases', own);
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted({
      safetyPhrases: { h_statements: {}, p_statements: {}, pictograms: [] },
      properties: { form: 'solid' },
    }));

    await instance.extractFromSheet(sheetPath);

    expect(instance.state.chemical.chemical_data[0].safetyPhrases).toEqual(own);
    expect(notify.firstCall.args[0].message).toEqual(expect.stringContaining('existing ones are kept'));
  });

  it('shows the reason a request failed', async () => {
    sinon.stub(ChemicalFetcher, 'extractFromSds').rejects(new Error('path is missing'));

    await instance.extractFromSheet(sheetPath);

    expect(instance.state.extractingSheet).toEqual('');
    expect(instance.state.warningMessage).toEqual('Could not read this safety data sheet: path is missing');
  });

  it('treats an error body from the endpoint as a failure', async () => {
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves({ error: 'boom' });

    await instance.extractFromSheet(sheetPath);

    expect(instance.state.warningMessage).toEqual('Could not read this safety data sheet: boom');
  });

  it('starts no second extraction while one is running', () => {
    const stub = sinon.stub(ChemicalFetcher, 'extractFromSds').returns(new Promise(() => {}));

    instance.extractFromSheet(sheetPath);
    instance.extractFromSheet('/safety_sheets/merck/other_0000000000000000.pdf');

    expect(stub.calledOnce).toBe(true);
    const button = shallow(
      <div>{instance.renderSdsExtraction('/safety_sheets/merck/other_0000000000000000.pdf')}</div>
    ).find('#extract-sds');
    expect(button.prop('disabled')).toBe(true);
  });

  it('drops a result that arrives after the tab unmounted', async () => {
    let resolve;
    sinon.stub(ChemicalFetcher, 'extractFromSds').returns(new Promise((r) => { resolve = r; }));

    const pending = instance.extractFromSheet(sheetPath);
    instance.componentWillUnmount();
    resolve(extracted({ properties: { form: 'liquid' } }));
    await pending;

    expect(freshSample.xref.form).toBeUndefined();
    expect(handleUpdateSample.called).toBe(false);
    expect(notify.called).toBe(false);
  });

  it('fills the phrases of an SBMM sample without touching its properties', async () => {
    const sbmm = { id: 7, xref: {} };
    instance = shallow(
      React.createElement(ChemicalTab, {
        sample: sbmm, type: 'SBMM', saveInventory: false, editChemical: sinon.spy(), setSaveInventory: sinon.spy(),
      })
    ).instance();
    sinon.stub(instance, 'notify');
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves(extracted({ properties: { form: 'liquid' } }));

    await instance.extractFromSheet(sheetPath);

    expect(instance.state.warningMessage).toEqual('');
    expect(sbmm.xref).toEqual({});
    expect(instance.state.chemical.chemical_data[0].safetyPhrases.h_statements).toEqual({ H225: ' Highly flammable' });
  });

  it('enables the button only for a path the extractor accepts', () => {
    const disabledFor = (path) => shallow(<div>{instance.renderSdsExtraction(path)}</div>)
      .find('#extract-sds').prop('disabled');

    expect(disabledFor(sheetPath)).toBe(false);
    expect(disabledFor('https://evil.example/safety_sheets/merck/x.pdf')).toBe(true);
    expect(disabledFor('/safety_sheets/../config/x.pdf')).toBe(true);
  });
});

describe('ChemicalTab when the store hands back a new sample', () => {
  const sheetPath = '/safety_sheets/merck/252549_c0161049cda26386.pdf';
  let wrapper;

  const savedSample = () => {
    const saved = Sample.buildEmpty(2);
    saved.isNew = false;
    return saved;
  };
  const serverChemical = () => {
    const chemical = createChemical([{ safetySheetPath: [{ merck_link: sheetPath }] }]);
    chemical.updateChecksum();
    return chemical;
  };
  const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

  beforeEach(async () => {
    sinon.stub(ChemicalFetcher, 'fetchChemical').callsFake(() => Promise.resolve(serverChemical()));
    sinon.stub(ChemicalFetcher, 'llmAvailable').resolves(false);
    sinon.stub(ElementActions, 'updateSample');
    wrapper = shallow(React.createElement(ChemicalTab, {
      sample: savedSample(),
      type: 'sample',
      saveInventory: false,
      editChemical: sinon.spy(),
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
    }));
    sinon.stub(wrapper.instance(), 'notify');
    await flush();
  });

  afterEach(() => { sinon.restore(); });

  it('keeps what the built-in reader filled in when saving the sample replaces it', async () => {
    sinon.stub(ChemicalFetcher, 'extractFromSds').resolves({
      safetyPhrases: { h_statements: { H225: ' Highly flammable' }, p_statements: {}, pictograms: [] },
      properties: { form: 'liquid' },
      diagnostics: { notes: [], errors: [], phrases: { source: 'codes' } },
    });

    await wrapper.instance().extractFromSheet(sheetPath);
    expect(ElementActions.updateSample.calledOnce).toBe(true);
    wrapper.setProps({ sample: savedSample() });
    await flush();

    const data = wrapper.state('chemical')._chemical_data[0];
    expect(Object.keys(data.safetyPhrases.h_statements)).toEqual(['H225']);
    expect(data.sdsExtractedProperties[sheetPath]).toEqual({ form: 'liquid' });
  });

  it('still picks up the chemical data of a refetched sample when nothing is unsaved', async () => {
    wrapper.setProps({ sample: savedSample() });
    await flush();

    expect(ChemicalFetcher.fetchChemical.calledTwice).toBe(true);
  });

  it('keeps an edit typed while the refetch was on its way', async () => {
    let answer;
    ChemicalFetcher.fetchChemical.callsFake(() => new Promise((resolve) => { answer = resolve; }));
    wrapper.setProps({ sample: savedSample() });
    wrapper.instance().handleFieldChanged('status', 'Out of stock');

    answer(serverChemical());
    await flush();

    expect(wrapper.state('chemical')._chemical_data[0].status).toEqual('Out of stock');
  });
});

describe('ChemicalTab reopened while an AI run is going', () => {
  const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); }; // eslint-disable-line no-await-in-loop
  const minutesAgo = (n) => new Date(Date.now() - n * 60 * 1000).toISOString();
  const OLD = { extracted_at: '2026-10-07T09:00:00Z' };
  let clock;
  let wrapper;

  const mountWith = async (data, xref = {}) => {
    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    sinon.stub(ChemicalFetcher, 'fetchChemical').callsFake(() => Promise.resolve(createChemical([data])));
    sinon.stub(ChemicalFetcher, 'llmAvailable').resolves(true);
    sinon.stub(ElementActions, 'updateSample');
    const saved = Sample.buildEmpty(2);
    saved.isNew = false;
    saved.xref = xref;
    wrapper = shallow(React.createElement(ChemicalTab, {
      sample: saved,
      type: 'sample',
      saveInventory: false,
      editChemical: sinon.spy(),
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
    }));
    await settle();
  };
  const pollOnce = async () => { clock.tick(3000); await settle(); };

  afterEach(() => {
    wrapper.unmount();
    clock.restore();
    sinon.restore();
  });

  it('follows an unfinished run again until its result lands', async () => {
    await mountWith({ extraction_run: { token: 't', started_at: minutesAgo(1) }, aiExtraction: OLD });
    expect(wrapper.state('loadingExtractSds')).toBe(true);

    await pollOnce();
    expect(wrapper.state('loadingExtractSds')).toBe(true);

    ChemicalFetcher.fetchChemical.callsFake(() => Promise.resolve(createChemical([{
      extraction_run: { token: 't', started_at: minutesAgo(1), finished_at: minutesAgo(0) },
      aiExtraction: { extracted_at: '2026-10-07T09:05:00Z' },
    }])));
    await pollOnce();
    expect(wrapper.state('loadingExtractSds')).toBe(false);
    expect(wrapper.state('chemical')._chemical_data[0].aiExtraction.extracted_at).toEqual('2026-10-07T09:05:00Z');
  });

  it('leaves a finished run alone', async () => {
    await mountWith({ extraction_run: { started_at: minutesAgo(1), finished_at: minutesAgo(0) }, aiExtraction: OLD });

    expect(wrapper.state('loadingExtractSds')).toBe(false);
    await pollOnce();
    expect(ChemicalFetcher.fetchChemical.calledOnce).toBe(true);
  });

  it('applies the properties of a run that finished while the tab was closed', async () => {
    await mountWith({
      extraction_run: { started_at: minutesAgo(9), finished_at: minutesAgo(8) },
      aiExtraction: OLD,
      extractedProperties: { form: 'liquid' },
    });

    const { sample, handleUpdateSample } = wrapper.instance().props;
    expect(sample.xref.form).toEqual('liquid');
    expect(sample.xref.ai_extraction_applied).toEqual(OLD.extracted_at);
    expect(handleUpdateSample.calledOnce).toBe(true);
  });

  it('does not apply a result the sample already took', async () => {
    await mountWith(
      { aiExtraction: OLD, extractedProperties: { form: 'liquid' } },
      { form: 'corrected by hand', ai_extraction_applied: OLD.extracted_at },
    );

    const { sample, handleUpdateSample } = wrapper.instance().props;
    expect(sample.xref.form).toEqual('corrected by hand');
    expect(handleUpdateSample.called).toBe(false);
  });

  it('leaves a run past the job deadline alone', async () => {
    await mountWith({ extraction_run: { started_at: minutesAgo(21) } });

    expect(wrapper.state('loadingExtractSds')).toBe(false);
    await pollOnce();
    expect(ChemicalFetcher.fetchChemical.calledOnce).toBe(true);
  });
});

describe('ChemicalTab extraction mode picker', () => {
  const sheetPath = '/safety_sheets/merck/33009_0123456789abcdef.pdf';
  let instance;

  const render = () => shallow(<div>{instance.renderSdsExtraction(sheetPath)}</div>);
  const picker = () => shallow(<div>{instance.renderModePicker(sheetPath)}</div>);

  beforeEach(() => {
    sinon.stub(ChemicalFetcher, 'fetchChemical').resolves(createChemical());
    sinon.stub(ChemicalFetcher, 'llmAvailable').resolves(false);
    instance = shallow(
      React.createElement(ChemicalTab, {
        sample: Sample.buildEmpty(2),
        type: 'sample',
        saveInventory: false,
        editChemical: sinon.spy(),
        setSaveInventory: sinon.spy(),
        handleUpdateSample: sinon.spy(),
      })
    ).instance();
    sinon.stub(instance, 'notify');
    instance.setState({ chemical: createChemical([{ safetySheetPath: [{ merck_link: sheetPath }] }]) });
  });

  afterEach(() => { sinon.restore(); });

  it('reads the sheet straight away when the built-in reader is the only route', () => {
    const stub = sinon.stub(ChemicalFetcher, 'extractFromSds').returns(new Promise(() => {}));

    render().find('#extract-sds').simulate('click');

    expect(stub.calledOnceWith(sheetPath)).toBe(true);
    expect(render().find(OverlayTrigger).filterWhere((o) => o.prop('trigger') === 'click').exists()).toBe(false);
  });

  it('asks which route to take once an AI provider is set up', () => {
    instance.setState({ llmAvailable: true });

    const trigger = render().find(OverlayTrigger).filterWhere((o) => o.prop('trigger') === 'click');
    expect(trigger.exists()).toBe(true);
    expect(trigger.find('#extract-sds').prop('onClick')).toBeUndefined();

    trigger.prop('onToggle')(true);
    expect(instance.state.modePickerSheet).toEqual(sheetPath);
  });

  it('runs the built-in reader from the default option and closes the picker', () => {
    instance.setState({ llmAvailable: true, modePickerSheet: sheetPath });
    const stub = sinon.stub(ChemicalFetcher, 'extractFromSds').returns(new Promise(() => {}));

    picker().find('#extract-sds-builtin').simulate('click');

    expect(stub.calledOnceWith(sheetPath)).toBe(true);
    expect(instance.state.modePickerSheet).toEqual('');
  });

  it('queues the AI job for the sheet of the row it was chosen on', async () => {
    instance.setState({ llmAvailable: true, modePickerSheet: sheetPath });
    const stub = sinon.stub(ChemicalFetcher, 'extractSds').resolves({});
    sinon.stub(instance, 'startExtractionPolling');

    await picker().find('#extract-sds-ai').prop('onClick')();

    expect(stub.calledOnceWith(instance.props.sample.id, sheetPath)).toBe(true);
    const button = render().find('#extract-sds');
    expect(button.prop('disabled')).toBe(true);
    expect(button.children().map((c) => c.text()).join('')).toContain('Extracting with AI');
  });

  it('offers only the built-in reader on an SBMM sample, and never queues the AI job for one', async () => {
    instance = shallow(React.createElement(ChemicalTab, {
      sample: { id: 7, xref: {} },
      type: 'SBMM',
      saveInventory: false,
      editChemical: sinon.spy(),
      setSaveInventory: sinon.spy(),
    })).instance();
    instance.setState({ llmAvailable: true });
    const queue = sinon.stub(ChemicalFetcher, 'extractSds').resolves({});
    const read = sinon.stub(ChemicalFetcher, 'extractFromSds').returns(new Promise(() => {}));

    expect(render().find(OverlayTrigger).filterWhere((o) => o.prop('trigger') === 'click').exists()).toBe(false);
    render().find('#extract-sds').simulate('click');
    await instance.extractWithAi(sheetPath);

    expect(read.calledOnceWith(sheetPath)).toBe(true);
    expect(queue.called).toBe(false);
  });

  it('resets the row when the job cannot be queued', async () => {
    sinon.stub(ChemicalFetcher, 'extractSds').rejects(new Error('No LLM extraction service is configured.'));

    await instance.extractWithAi(sheetPath);

    expect(instance.state.loadingExtractSds).toBe(false);
    expect(instance.notify.lastCall.args[0].message).toEqual('No LLM extraction service is configured.');
  });
});

describe('ChemicalTab fetched properties tabs', () => {
  const SHEET = '/safety_sheets/merck/33009_0123456789abcdef.pdf';
  const OTHER = '/safety_sheets/thermofisher/A12345_0123456789abcdef.pdf';
  const AI = {
    extracted_at: '2026-10-07T09:00:00Z', chemical_name: 'Phenol', model: 'kit.glm-5.3-flash', sheet_path: SHEET,
  };
  let instance;

  beforeEach(() => {
    sinon.stub(ChemicalFetcher, 'fetchChemical').resolves(createChemical());
    sinon.stub(ChemicalFetcher, 'llmAvailable').resolves(true);
    instance = shallow(React.createElement(ChemicalTab, {
      sample: Sample.buildEmpty(2),
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      editChemical: sinon.spy(),
    })).instance();
  });

  afterEach(() => { sinon.restore(); });

  const open = (data, sheet = SHEET) => {
    instance.setState({ chemical: createChemical([data]) });
    instance.handlePropertiesModal(sheet);
    return shallow(<div>{instance.renderPropertiesModal()}</div>).find(AppModal);
  };
  const tabKeys = (modal) => modal.find(Tab).map((t) => t.prop('eventKey'));
  const viewDisabled = (sheet) => shallow(<div>{instance.renderSdsExtraction(sheet)}</div>)
    .find(Button).filterWhere((b) => b.find('i.fa-file-text').exists())
    .prop('disabled');

  it('shows only the built-in tab when the AI has not read the sheet', () => {
    expect(tabKeys(open({ sdsExtractedProperties: { [SHEET]: { form: 'Liquid' } } }))).toEqual(['builtin']);
  });

  it('shows only the AI tab when the built-in reader has not read the sheet', () => {
    const modal = open({ aiExtraction: AI, extractedProperties: { boiling_point: '181.7 °C' } });

    expect(tabKeys(modal)).toEqual(['ai']);
    const metadata = modal.find({ controlId: 'aiMetadataSection' }).find({ as: 'textarea' });
    expect(metadata.prop('value')).toEqual('Chemical: Phenol');
  });

  it('shows both tabs, the built-in one first, and copies the tab that is open', () => {
    const data = {
      sdsExtractedProperties: { [SHEET]: { form: 'Liquid' } },
      aiExtraction: AI,
      extractedProperties: { boiling_point: '181.7 °C' },
    };
    const modal = open(data);
    const copyText = (m) => shallow(<div>{m.prop('title')}</div>).find(CopyButton).prop('text');

    expect(tabKeys(modal)).toEqual(['builtin', 'ai']);
    expect(modal.find(Tabs).prop('activeKey')).toEqual('builtin');
    expect(copyText(modal)).toEqual('Form: Liquid');

    modal.find(Tabs).prop('onSelect')('ai');
    const switched = shallow(<div>{instance.renderPropertiesModal()}</div>).find(AppModal);
    expect(switched.find(Tabs).prop('activeKey')).toEqual('ai');
    expect(copyText(switched)).toEqual('Boiling point: 181.7 °C');
  });

  it('keeps the AI result to the sheet it was read from', () => {
    instance.setState({ chemical: createChemical([{ aiExtraction: AI }]) });

    expect(viewDisabled(SHEET)).toBe(false);
    expect(viewDisabled(OTHER)).toBe(true);
    expect(tabKeys(open({ aiExtraction: AI }, OTHER))).toEqual([]);
  });

  it('shows an AI result that names no sheet under every sheet', () => {
    const legacy = { extracted_at: AI.extracted_at, chemical_name: 'Phenol' };
    instance.setState({ chemical: createChemical([{ aiExtraction: legacy }]) });

    expect(viewDisabled(OTHER)).toBe(false);
    expect(tabKeys(open({ aiExtraction: legacy }, OTHER))).toEqual(['ai']);
  });

  it('no longer offers the AI result from the extraction picker', () => {
    instance.setState({ chemical: createChemical([{ aiExtraction: AI }]) });

    const picker = shallow(<div>{instance.renderModePicker(SHEET)}</div>);
    expect(picker.text()).not.toContain('View last AI extraction');
  });
});

describe('ChemicalTab LLM property mapping', () => {
  // Verbatim from an extraction of a p-Xylene sheet: the sheet's wording, comma decimals.
  const extractedProperties = {
    boiling_point: '138 °C - lit.',
    melting_point: '12 - 13 °C - lit.',
    flash_point: '27 °C - closed cup',
    density: '0,861 g/cm3 at 20 °C - lit.',
    form: 'liquid',
    solubility: '146 g/l at 25 °C - partly soluble',
  };

  let llmSample = null;

  beforeEach(() => {
    sinon.stub(ElementActions, 'updateSample');
    llmSample = Sample.buildEmpty(2);
    const wrapper = shallow(
      React.createElement(ChemicalTab, {
        sample: llmSample,
        type: 'sample',
        saveInventory: false,
        setSaveInventory: sinon.spy(),
        handleUpdateSample: sinon.spy(),
        editChemical: sinon.spy(),
      })
    );
    wrapper.instance().mapLlmPropertiesToSample(new Chemical({ _chemical_data: [{ extractedProperties }] }));
  });

  afterEach(() => { sinon.restore(); });

  it('writes the density as a number, without the unit and reference temperature', () => {
    expect(llmSample.density).toBe(0.861);
  });

  it('writes the flash point as a value and a unit, without the method', () => {
    expect(llmSample.xref.flash_point).toEqual({ unit: '°C', value: 27 });
  });

  it('writes the melting point as the range the sheet states', () => {
    expect(llmSample.melting_point_lowerbound).toBe(12);
    expect(llmSample.melting_point_upperbound).toBe(13);
  });

  it('writes a single-valued boiling point open-ended', () => {
    expect(llmSample.boiling_point_lowerbound).toBe(138);
    expect(llmSample.boiling_point_upperbound).toBeFalsy();
  });

  it('writes the free-text fields as the sheet words them', () => {
    expect(llmSample.xref.form).toBe('liquid');
    expect(llmSample.xref.solubility).toBe('146 g/l at 25 °C - partly soluble');
  });

  it('neither writes nor saves a purity, which no sample field shows', () => {
    const pure = Sample.buildEmpty(2);
    const handleUpdateSample = sinon.spy();
    const tab = shallow(React.createElement(ChemicalTab, {
      sample: pure, type: 'sample', saveInventory: false, setSaveInventory: sinon.spy(), handleUpdateSample,
      editChemical: sinon.spy(),
    })).instance();
    tab.mapLlmPropertiesToSample(new Chemical({ _chemical_data: [{ extractedProperties: { purity: '99 %' } }] }));

    expect(pure.xref.purity).toBeUndefined();
    expect(handleUpdateSample.called).toBe(false);
  });
});

describe('ChemicalTab LLM property mapping, values the sample cannot take', () => {
  let llmSample;
  let handleUpdateSample;
  let notify;

  const mapAi = (extractedProperties) => {
    llmSample = Sample.buildEmpty(2);
    llmSample._checksum = llmSample.checksum(); // nothing unsaved, so the result may be saved
    handleUpdateSample = sinon.spy();
    const instance = shallow(React.createElement(ChemicalTab, {
      sample: llmSample,
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      handleUpdateSample,
      editChemical: sinon.spy(),
    })).instance();
    notify = sinon.stub(instance, 'notify');
    instance.mapLlmPropertiesToSample(new Chemical({ _chemical_data: [{ extractedProperties }] }));
  };

  beforeEach(() => { sinon.stub(ElementActions, 'updateSample'); });
  afterEach(() => { sinon.restore(); });

  it('writes a flash point in Celsius, not the Fahrenheit conversion after it', () => {
    mapAi({ flash_point: '11 °C (52 °F)' });

    expect(llmSample.xref.flash_point).toEqual({ unit: '°C', value: 11 });
  });

  it('leaves a boiling point given in Fahrenheit alone', () => {
    mapAi({ boiling_point: '148 °F (64 °C)' });

    expect(llmSample.boiling_point_lowerbound).toBeFalsy();
  });

  [
    '790 kg/m³ at 20 °C',
    'at 20 °C: 0.79 g/cm³',
    'Relative density 2.7 (air = 1)',
  ].forEach((density) => {
    it(`leaves the density alone for "${density}"`, () => {
      mapAi({ density });

      expect(llmSample.density).toEqual(0);
    });
  });

  it('saves nothing when no value fits', () => {
    mapAi({ boiling_point: '148 °F (64 °C)', density: '790 kg/m³ at 20 °C' });

    expect(handleUpdateSample.called).toBe(false);
    expect(ElementActions.updateSample.called).toBe(false);
  });

  it('saves what fits without a toast of its own, leaving the report to the job notification', () => {
    mapAi({ flash_point: '11 °C (52 °F)', density: '790 kg/m³ at 20 °C' });

    expect(handleUpdateSample.calledOnceWith(llmSample)).toBe(true);
    expect(ElementActions.updateSample.calledOnce).toBe(true);
    expect(notify.called).toBe(false);
  });
});

describe('ChemicalTab AI extraction polling', () => {
  // A bare instance: the polling chain is instance state and timers, and a renderer
  // would replace the context the toast goes through on every setState.
  let instance = null;

  beforeEach(() => {
    instance = new ChemicalTab({
      sample: Sample.buildEmpty(2),
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
      editChemical: sinon.spy(),
    });
    instance.setState = (patch) => {
      instance.state = { ...instance.state, ...patch };
    };
    instance.context = { notifications: { add: sinon.spy() } };
    instance.setState({ loadingExtractSds: true });
  });

  afterEach(() => {
    clearTimeout(instance._extractionPollTimer);
  });

  const toasts = () => instance.context.notifications.add;

  it('keeps the button waiting while the extraction is still within the usual time', () => {
    instance.startExtractionPolling(1, null, null, 5);

    expect(instance.state.loadingExtractSds).toBe(true);
    expect(toasts().called).toBe(false);
  });

  it('stops the button and says a notification will follow once it runs long', () => {
    instance.startExtractionPolling(1, null, null, 30);

    expect(instance.state.loadingExtractSds).toBe(false);
    expect(toasts().calledOnce).toBe(true);
    expect(toasts().firstCall.args[0].message).toEqual(expect.stringContaining('notification'));
  });

  it('keeps polling after it has said so', () => {
    instance.startExtractionPolling(1, null, null, 30);

    expect(instance._extractionPollTimer).toBeTruthy();
  });

  it('gives up silently at the ceiling', () => {
    instance.startExtractionPolling(1, null, null, 140);

    expect(instance.state.loadingExtractSds).toBe(false);
    expect(toasts().called).toBe(false);
  });
});

describe('ChemicalTab AI extraction run', () => {
  const sheetPath = '/safety_sheets/merck/33009_0123456789abcdef.pdf';
  const finished = () => createChemical([{
    aiExtraction: { extracted_at: '2026-10-09T10:00:00Z' },
    extractedProperties: { form: 'liquid' },
  }]);
  const busy = () => Object.assign(new Error('An extraction is already running for this sample.'), { status: 409 });

  let clock;
  let instance;
  let handleUpdateSample;
  let fetchChemical;
  let notify;

  // Promise callbacks are not timers, so this drains them while setTimeout stays faked.
  const flush = () => new Promise((resolve) => { setImmediate(resolve); });
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  // A bare instance, as above: React drops a setState after unmount, where the shallow
  // renderer throws and would end the continuation before the step under test.
  const closeTab = () => instance.componentWillUnmount();

  beforeEach(() => {
    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fetchChemical = sinon.stub(ChemicalFetcher, 'fetchChemical').resolves(createChemical([{}]));
    sinon.stub(ElementActions, 'updateSample');
    handleUpdateSample = sinon.spy();
    const runSample = Sample.buildEmpty(2);
    runSample._checksum = runSample.checksum(); // nothing unsaved, so the result may be saved
    instance = new ChemicalTab({
      sample: runSample,
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      handleUpdateSample,
      editChemical: sinon.spy(),
    });
    instance.setState = (patch) => {
      instance.state = { ...instance.state, ...patch };
    };
    notify = sinon.stub(instance, 'notify');
  });

  afterEach(() => { sinon.restore(); });

  it('saves nothing when the result arrives after the tab closed', async () => {
    const poll = deferred();
    fetchChemical.returns(poll.promise);
    instance.startExtractionPolling(1, null, null, 0);
    clock.tick(3000);

    closeTab();
    poll.resolve(finished());
    await flush();

    expect(handleUpdateSample.called).toBe(false);
    expect(ElementActions.updateSample.called).toBe(false);
  });

  it('keeps one polling chain when a new run starts while the last one still polls', async () => {
    sinon.stub(ChemicalFetcher, 'extractSds').resolves({});
    instance.startExtractionPolling(1, null, null, 30);
    expect(instance.state.loadingExtractSds).toBe(false);

    await instance.extractWithAi(sheetPath);
    fetchChemical.resolves(finished());
    clock.tick(3000);
    await flush();

    expect(fetchChemical.callCount).toEqual(2); // the run's baseline read and one poll
    expect(ElementActions.updateSample.calledOnce).toBe(true);
  });

  it('does not let a retired chain release the button of the run that replaced it', async () => {
    const inFlight = deferred();
    fetchChemical.returns(inFlight.promise);
    instance.startExtractionPolling(1, null, null, 139);
    clock.tick(3000);

    fetchChemical.resolves(createChemical([{}]));
    sinon.stub(ChemicalFetcher, 'extractSds').resolves({});
    await instance.extractWithAi(sheetPath);
    inFlight.reject(new Error('HTTP 502'));
    await flush();

    expect(instance.state.loadingExtractSds).toBe(true);
  });

  it('drops the answer a retired chain still had in flight', async () => {
    const inFlight = deferred();
    fetchChemical.returns(inFlight.promise);
    instance.startExtractionPolling(1, null, null, 30);
    clock.tick(3000);

    fetchChemical.resolves(createChemical([{}]));
    sinon.stub(ChemicalFetcher, 'extractSds').resolves({});
    await instance.extractWithAi(sheetPath);
    inFlight.resolve(finished());
    await flush();
    fetchChemical.resolves(finished());
    clock.tick(3000);
    await flush();

    expect(ElementActions.updateSample.calledOnce).toBe(true);
  });

  it('starts no polling when the job is queued after the tab closed', async () => {
    const submit = deferred();
    sinon.stub(ChemicalFetcher, 'extractSds').returns(submit.promise);
    const run = instance.extractWithAi(sheetPath);
    await flush();

    closeTab();
    submit.resolve({});
    await run;

    expect(clock.countTimers()).toEqual(0);
    expect(notify.called).toBe(false);
  });

  it('stays quiet when the submit fails after the tab closed', async () => {
    const submit = deferred();
    sinon.stub(ChemicalFetcher, 'extractSds').returns(submit.promise);
    const run = instance.extractWithAi(sheetPath);
    await flush();

    closeTab();
    submit.reject(new Error('HTTP 502'));
    await run;

    expect(notify.called).toBe(false);
  });

  it('follows the run already going instead of reporting a failure', async () => {
    sinon.stub(ChemicalFetcher, 'extractSds').rejects(busy());
    const startPolling = sinon.spy(instance, 'startExtractionPolling');

    await instance.extractWithAi(sheetPath);

    expect(notify.lastCall.args[0]).toEqual(expect.objectContaining({
      level: 'info', message: 'An extraction is already running for this sample.',
    }));
    expect(startPolling.calledOnce).toBe(true);
    expect(instance.state.loadingExtractSds).toBe(true);
  });

  it('resets the button and polls nothing when the server refuses the job', async () => {
    const refused = Object.assign(new Error('No LLM extraction service is configured.'), { status: 503 });
    sinon.stub(ChemicalFetcher, 'extractSds').rejects(refused);
    const startPolling = sinon.spy(instance, 'startExtractionPolling');

    await instance.extractWithAi(sheetPath);

    expect(instance.state.loadingExtractSds).toBe(false);
    expect(notify.lastCall.args[0]).toEqual(expect.objectContaining({
      level: 'error', message: 'No LLM extraction service is configured.',
    }));
    expect(startPolling.called).toBe(false);
  });
});

describe('ChemicalTab helpers', () => {
  describe('searchStateFromResponse', () => {
    it('keeps an All vendors overview that found something', () => {
      const overview = { sds_vendors: [{ vendor: 'Sigma-Aldrich' }], catalogue_vendors: [] };
      expect(ChemicalTab.searchStateFromResponse(overview)).toEqual({ vendorOverview: overview, searchResults: [] });
    });

    it('turns an empty overview into its message, like a single vendor miss', () => {
      const empty = { sds_vendors: [], catalogue_vendors: [], message: 'No safety data sheet found from any vendor' };
      expect(ChemicalTab.searchStateFromResponse(empty)).toEqual({
        vendorOverview: null,
        searchResults: ['No safety data sheet found from any vendor'],
      });
    });

    it('lists a single vendor answer as rows', () => {
      const row = { merck_link: 'https://www.sigmaaldrich.com/DE/en/sds/sigald/179124' };
      expect(ChemicalTab.searchStateFromResponse({ merck_link: row })).toEqual({
        searchResults: [row],
        vendorOverview: null,
      });
    });

    it('warns instead of listing when the request failed', () => {
      const state = ChemicalTab.searchStateFromResponse(null);
      expect(state.searchResults).toEqual([]);
      expect(state.warningMessage).toEqual(expect.stringContaining('did not return'));
    });
  });

  describe('tryRoutesInOrder', () => {
    it('stops at the first route that succeeds', async () => {
      const run = sinon.stub();
      run.withArgs('browser').rejects(new Error('cors'));
      run.withArgs('server').resolves('saved');

      await expect(ChemicalTab.tryRoutesInOrder(['browser', 'server'], run)).resolves.toEqual('saved');
      sinon.assert.callCount(run, 2);
    });

    it('reports the first failure once every route is spent', async () => {
      const run = sinon.stub();
      run.withArgs('browser').rejects(new Error('first'));
      run.withArgs('server').rejects(new Error('second'));

      await expect(ChemicalTab.tryRoutesInOrder(['browser', 'server'], run)).rejects.toThrow('first');
    });

    it('tries nothing further after a final refusal', async () => {
      const run = sinon.stub().rejects(Object.assign(new Error('already held'), { final: true }));

      await expect(ChemicalTab.tryRoutesInOrder(['server', 'browser'], run)).rejects.toThrow('already held');
      sinon.assert.calledOnce(run);
    });

    it('rejects when there is no route at all', async () => {
      await expect(ChemicalTab.tryRoutesInOrder([], sinon.stub())).rejects.toThrow('no save route');
    });
  });

  describe('buildAttachmentForm', () => {
    const attachment = {
      sample: { id: 7, xref: { cas: '67-64-1' } },
      productNumber: '179124',
      vendorName: 'Merck',
      attachedFile: new File(['%PDF'], '179124.pdf'),
    };

    it('carries the sample, vendor and file the endpoint requires', () => {
      const form = ChemicalTab.buildAttachmentForm(attachment);
      expect(form.get('sample_id')).toEqual('7');
      expect(form.get('cas')).toEqual('67-64-1');
      expect(form.get('vendor_product')).toEqual('merckProductInfo');
      expect(JSON.parse(form.get('vendor_info'))).toEqual({ productNumber: '179124', vendor: 'Merck' });
      expect(form.has('chemical_data')).toBe(false);
    });

    it('adds the links and the current chemical data when there are any', () => {
      const form = ChemicalTab.buildAttachmentForm({
        ...attachment,
        productLink: 'https://www.sigmaaldrich.com/DE/de/product/sigald/179124',
        safetySheetLink: 'https://www.sigmaaldrich.com/DE/en/sds/sigald/179124',
        chemicalData: { safetySheetPath: [] },
      });
      expect(JSON.parse(form.get('vendor_info'))).toEqual(expect.objectContaining({
        productLink: 'https://www.sigmaaldrich.com/DE/de/product/sigald/179124',
        sdsLink: 'https://www.sigmaaldrich.com/DE/en/sds/sigald/179124',
      }));
      expect(JSON.parse(form.get('chemical_data'))).toEqual({ safetySheetPath: [] });
    });
  });

  describe('describeSheet', () => {
    const saved = (number, hash, vendor = 'merck') => ({
      [`${number}_${hash}_link`]: `/safety_sheets/${vendor}/${number}_${hash}.pdf`,
    });
    const first = saved('179124', 'aaaaaaaaaaaaaaaa');
    const second = saved('179124', 'bbbbbbbbbbbbbbbb');
    const other = saved('270709', 'cccccccccccccccc');

    it('titles a search row by vendor and product number', () => {
      const row = {
        fisher_link: 'https://www.fishersci.com/store/msds?partNumber=AC327840025',
        fisher_product_number: 'AC327840025',
        fisher_product_link: 'https://www.thermofisher.com/order/catalog/product/327840025',
      };
      expect(ChemicalTab.describeSheet(row, 0, [])).toEqual({
        link: row.fisher_link,
        title: 'Safety Data Sheet from Thermofisher - AC327840025',
      });
    });

    it('titles a saved sheet from its path, without a version when it is the only one', () => {
      expect(ChemicalTab.describeSheet(first, 0, [first, other]).title)
        .toEqual('Safety Data Sheet from Sigma-Aldrich - 179124');
    });

    it('numbers the sheets held for one vendor and product in list order', () => {
      const list = [first, other, second];
      expect(ChemicalTab.describeSheet(first, 0, list).title).toEqual(expect.stringMatching(/179124 v1$/));
      expect(ChemicalTab.describeSheet(second, 2, list).title).toEqual(expect.stringMatching(/179124 v2$/));
    });

    it('reads the product number from a sheet saved with the older _web_ marker', () => {
      const legacy = { '179124_x_link': '/safety_sheets/merck/179124_web_aaaaaaaaaaaaaaaa.pdf' };
      expect(ChemicalTab.describeSheet(legacy, 0, [legacy]).title).toEqual(expect.stringContaining('179124'));
    });

    it('describes a row with no usable link without throwing', () => {
      expect(ChemicalTab.describeSheet({}, 0, [])).toEqual({
        link: null, title: 'Safety Data Sheet from queried vendor',
      });
    });

    it('renders no link for a stored value that is not a web URL or a saved sheet', () => {
      const tampered = { '179124_aaaaaaaaaaaaaaaa_link': 'javascript:alert(1)' };
      expect(ChemicalTab.describeSheet(tampered, 0, [tampered]).link).toBeNull();
    });
  });

  describe('safeHref', () => {
    it('keeps web URLs and saved sheet paths', () => {
      expect(ChemicalTab.safeHref('https://www.sigmaaldrich.com/DE/en/sds/sigald/179124'))
        .toEqual('https://www.sigmaaldrich.com/DE/en/sds/sigald/179124');
      expect(ChemicalTab.safeHref(' http://example.org/x ')).toEqual('http://example.org/x');
      expect(ChemicalTab.safeHref('/safety_sheets/merck/179124_aaaaaaaaaaaaaaaa.pdf'))
        .toEqual('/safety_sheets/merck/179124_aaaaaaaaaaaaaaaa.pdf');
    });

    it('drops everything else', () => {
      ['javascript:alert(1)', 'data:text/html,hi', 'safety_sheets/x.pdf', '//evil.example/x', '', null, undefined, 5]
        .forEach((value) => expect(ChemicalTab.safeHref(value)).toBeNull());
    });
  });

  describe('ensureSafetySheetPath', () => {
    it('copies the stored sheets into the editable data when it has none', () => {
      const stored = [{ '179124_aaaaaaaaaaaaaaaa_link': '/safety_sheets/merck/179124_aaaaaaaaaaaaaaaa.pdf' }];
      const chemical = { chemical_data: [{ safetySheetPath: stored }], _chemical_data: [{}] };

      const sheets = ChemicalTab.ensureSafetySheetPath(chemical);
      expect(sheets).toEqual(stored);
      expect(sheets).not.toBe(stored);
      expect(chemical._chemical_data[0].safetySheetPath).toBe(sheets);
    });

    it('keeps sheets already edited in place', () => {
      const edited = [{ a_link: '/safety_sheets/merck/a.pdf' }];
      const chemical = {
        chemical_data: [{ safetySheetPath: [{ b_link: '/safety_sheets/merck/b.pdf' }] }],
        _chemical_data: [{ safetySheetPath: edited }],
      };
      expect(ChemicalTab.ensureSafetySheetPath(chemical)).toBe(edited);
    });

    it('builds the structure when the chemical has no editable data yet', () => {
      const chemical = {};
      expect(ChemicalTab.ensureSafetySheetPath(chemical)).toEqual([]);
      expect(chemical._chemical_data).toEqual([{ safetySheetPath: [] }]);
    });
  });
});

describe('ChemicalTab fetched properties copy button', () => {
  const SHEET = '/safety_sheets/merck/252549_web_8996a8681115b875.pdf';
  let wrapper;

  beforeEach(() => {
    sinon.stub(ChemicalFetcher, 'fetchChemical').resolves(null);
    wrapper = shallow(React.createElement(ChemicalTab, {
      sample: Sample.buildEmpty(2),
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
      editChemical: sinon.spy(),
    }));
  });

  afterEach(() => sinon.restore());

  const copyButton = () => shallow(<div>{wrapper.find(AppModal).prop('title')}</div>).find(CopyButton);

  it('is disabled until a sheet has been extracted', () => {
    expect(copyButton()).toHaveLength(1);
    expect(copyButton().prop('disabled')).toBe(true);
    expect(copyButton().prop('ariaLabel')).toEqual('Copy all properties');
  });

  it('puts copy all for the safety phrases in their section heading', () => {
    const phrases = { h_statements: { H225: ' x' }, p_statements: {}, pictograms: [] };
    wrapper.setState({ chemical: createChemical([{ safetyPhrases: phrases }]) });
    const heading = shallow(<div>{wrapper.instance().renderSafetyPhrases()}</div>).find('h6');
    expect(heading.text()).toContain('Safety phrases and pictograms');
    expect(heading.find(SafetyPhrasesCopyButton).prop('value')).toEqual(phrases);
  });

  it('sits in the modal title, next to the heading text', () => {
    expect(shallow(<div>{wrapper.find(AppModal).prop('title')}</div>).text()).toContain('Fetched Chemical Properties');
  });

  it('keeps the properties of a saved chemical viewable after a fresh render', () => {
    const remounted = shallow(React.createElement(ChemicalTab, {
      sample: Sample.buildEmpty(2),
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
      editChemical: sinon.spy(),
    }));
    remounted.setState({ chemical: createChemical([{ sdsExtractedProperties: { [SHEET]: { form: 'Liquid' } } }]) });
    const viewButton = shallow(<div>{remounted.instance().renderSdsExtraction(SHEET)}</div>)
      .find(Button).filterWhere((b) => b.find('i.fa-file-text').exists());
    expect(viewButton.prop('disabled')).toBe(false);
    remounted.unmount();
  });

  it('shows the properties an earlier vendor lookup stored for the same product', () => {
    const productNumber = SHEET.split('/').pop().split('_')[0];
    wrapper.setState({
      chemical: createChemical([{
        merckProductInfo: { productNumber, properties: { boiling_point: '78 °C' } },
        alfaProductInfo: { productNumber: 'other', properties: { boiling_point: '1 °C' } },
      }]),
    });
    expect(wrapper.instance().extractedPropertiesFor(SHEET)).toEqual({ boiling_point: '78 °C' });
  });

  it('prefers what extraction stored over an earlier vendor lookup', () => {
    const productNumber = SHEET.split('/').pop().split('_')[0];
    wrapper.setState({
      chemical: createChemical([{
        merckProductInfo: { productNumber, properties: { boiling_point: '78 °C' } },
        sdsExtractedProperties: { [SHEET]: { boiling_point: '79 °C' } },
      }]),
    });
    expect(wrapper.instance().extractedPropertiesFor(SHEET)).toEqual({ boiling_point: '79 °C' });
  });

  it('falls back to an earlier vendor lookup when extraction stored no properties', () => {
    const productNumber = SHEET.split('/').pop().split('_')[0];
    wrapper.setState({
      chemical: createChemical([{
        merckProductInfo: { productNumber, properties: { boiling_point: '78 °C' } },
        sdsExtractedProperties: { [SHEET]: {} },
      }]),
    });
    expect(wrapper.instance().extractedPropertiesFor(SHEET)).toEqual({ boiling_point: '78 °C' });
  });

  it('ignores another vendor\'s lookup with the same product number', () => {
    const productNumber = SHEET.split('/').pop().split('_')[0];
    wrapper.setState({
      chemical: createChemical([{ alfaProductInfo: { productNumber, properties: { boiling_point: '1 °C' } } }]),
    });
    expect(wrapper.instance().extractedPropertiesFor(SHEET)).toBeUndefined();
  });

  it('reads a Thermo Fisher sheet from the alfa lookup', () => {
    const sheet = '/safety_sheets/thermofisher/A11613_8996a8681115b875.pdf';
    wrapper.setState({
      chemical: createChemical([{ alfaProductInfo: { productNumber: 'A11613', properties: { form: 'Liquid' } } }]),
    });
    expect(wrapper.instance().extractedPropertiesFor(sheet)).toEqual({ form: 'Liquid' });
  });

  it('copies the shown properties with human labels', () => {
    wrapper.setState({
      viewChemicalPropertiesModal: true,
      viewPropertiesForSheet: SHEET,
      chemical: createChemical([{
        sdsExtractedProperties: {
          [SHEET]: { form: 'Liquid', boiling_point: '85 °C', vapor_pressure: '83 hPa (20 °C)' },
        },
      }]),
    });

    expect(copyButton().prop('disabled')).toBe(false);
    expect(copyButton().prop('text'))
      .toEqual('Form: Liquid\nBoiling point: 85 °C\nVapor pressure: 83 hPa (20 °C)');
    expect(copyButton().prop('html')).toContain('<td style="padding:2pt 12pt 2pt 0;vertical-align:top;font-weight:bold;">Form</td>');
  });
});

describe('ChemicalTab saving a change the server refuses', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('reports a failed save, keeps the edit pending and notifies', async () => {
    sinon.stub(ChemicalFetcher, 'update').resolves({ error: '401 Unauthorized' });
    const onInventorySaveComplete = sinon.spy();
    const editChemical = sinon.spy();
    const instance = shallow(React.createElement(ChemicalTab, {
      sample,
      type: 'sample',
      saveInventory: false,
      editChemical,
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
      onInventorySaveComplete,
    })).instance();
    const notify = sinon.stub(instance, 'notify');
    const chemical = createChemical([{ status: 'Ordered' }]);
    chemical.isNew = false;
    instance.setState({ chemical });

    instance.handleSubmitSave();
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(onInventorySaveComplete.calledOnceWith(false)).toBe(true);
    expect(editChemical.calledWith(true)).toBe(true);
    expect(notify.calledOnce).toBe(true);
  });
});

describe('ChemicalTab applying an AI extraction result', () => {
  const stopWaiting = { loadingExtractSds: false, aiExtractingSheet: '' };
  let wrapper;
  let instance;
  let notify;

  beforeEach(() => {
    sinon.stub(ElementActions, 'updateSample');
    wrapper = shallow(React.createElement(ChemicalTab, {
      sample: Sample.buildEmpty(2),
      type: 'sample',
      saveInventory: false,
      setSaveInventory: sinon.spy(),
      handleUpdateSample: sinon.spy(),
      editChemical: sinon.spy(),
    }));
    instance = wrapper.instance();
    notify = sinon.stub(instance, 'notify');
  });

  afterEach(() => { sinon.restore(); });

  it('keeps unsaved chemical edits and only stops the waiting state', () => {
    const edited = new Chemical({ _chemical_data: [{}] });
    edited.name = 'changed after loading';
    wrapper.setState({ chemical: edited });
    const arrived = new Chemical({ _chemical_data: [{ extractedProperties: { form: 'liquid' } }] });
    const setState = sinon.spy(instance, 'setState');
    const mapLlm = sinon.stub(instance, 'mapLlmPropertiesToSample');

    instance.applyAiResult(arrived, stopWaiting);

    sinon.assert.calledOnce(setState);
    sinon.assert.calledWith(setState, stopWaiting);
    expect(instance.state.chemical).toBe(edited);
    expect(mapLlm.called).toBe(false);
    expect(notify.calledOnce).toBe(true);
  });

  it('copies the job\'s keys into the edited chemical and drops the ones the job removed', () => {
    const edited = new Chemical({ _chemical_data: [{ status: 'Available', extraction_error: { failed_at: 't0' } }] });
    edited.name = 'changed after loading';
    wrapper.setState({ chemical: edited });
    const aiExtraction = { extracted_at: 't1' };
    const arrived = new Chemical({ _chemical_data: [{ status: 'Out of stock', aiExtraction }] });

    instance.applyAiResult(arrived, stopWaiting);

    expect(edited._chemical_data[0]).toEqual({ status: 'Available', aiExtraction });
  });

  it('keeps unsaved chemical edits when the run fails', () => {
    const edited = new Chemical({ _chemical_data: [{}] });
    edited.name = 'changed after loading';
    wrapper.setState({ chemical: edited });
    const extractionError = { failed_at: 't1' };
    const arrived = new Chemical({ _chemical_data: [{ extraction_error: extractionError }] });

    expect(instance.showFetchedChemical(arrived, stopWaiting)).toBe(false);

    expect(instance.state.chemical).toBe(edited);
    expect(edited._chemical_data[0].extraction_error).toEqual(extractionError);
    expect(notify.called).toBe(false);
  });

  it('replaces the chemical and maps the properties when nothing is unsaved', () => {
    const arrived = new Chemical({ _chemical_data: [{ extractedProperties: { form: 'liquid' } }] });
    const mapLlm = sinon.stub(instance, 'mapLlmPropertiesToSample');

    instance.applyAiResult(arrived, stopWaiting);

    expect(instance.state.chemical).toBe(arrived);
    expect(mapLlm.calledOnceWith(arrived)).toBe(true);
  });

  it('does not save the sample when mapping properties with save off', () => {
    const { written } = instance.mapToSampleProperties({ boiling_point: '100 °C' }, undefined, false);

    expect(written).toEqual(['boiling point']);
    expect(ElementActions.updateSample.called).toBe(false);
  });
});
