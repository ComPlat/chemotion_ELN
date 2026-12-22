import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// Loaded first: importing the component before the root store hits a circular import.
import 'src/stores/mobx/RootStore';
import ContainerDatasetModal from 'src/components/container/ContainerDatasetModal';
import DatasetModalContent, {
  ContainerDatasetModalContent,
} from 'src/components/container/ContainerDatasetModalContent';
import GenericDSDetails from 'src/components/generic/GenericDSDetails';
import UserStore from 'src/stores/alt/stores/UserStore';
import GenericDSsFetcher from 'src/fetchers/GenericDSsFetcher';

Enzyme.configure({ adapter: new Adapter() });

const datasetContainer = () => ({
  id: 11,
  name: 'NMR data',
  description: '',
  attachments: [],
  dataset: { id: 3, properties: { layers: {} } },
  extended_metadata: { instrument: '', hyperlinks: [] },
});

// A sample's analyses mark a read-only host with `disabled`, not `readOnly`.
describe('ContainerDatasetModal', () => {
  it('passes a disabled host on to the modal content', () => {
    const wrapper = shallow(
      <ContainerDatasetModal
        show
        onHide={() => {}}
        onChange={() => {}}
        updateContainerState={() => {}}
        disabled
        kind="CHMO:0000593 | 1H nuclear magnetic resonance spectroscopy (1H NMR)"
        datasetContainer={datasetContainer()}
        rootContainer={{ id: 1 }}
        element={{ type: 'sample' }}
      />
    );

    expect(wrapper.find(DatasetModalContent).prop('disabled')).toBe(true);
  });
});

describe('ContainerDatasetModalContent', () => {
  beforeEach(() => sinon.stub(UserStore, 'getState').returns({ dsKlasses: [] }));
  afterEach(() => sinon.restore());

  // The Metadata tab on its own: the full render reads the notification store from context.
  const genericDetails = (props) => {
    const content = new ContainerDatasetModalContent({
      mode: 'metadata',
      datasetContainer: datasetContainer(),
      element: { type: 'sample' },
      onChange: () => {},
      onModalHide: () => {},
      handleContainerSubmit: () => {},
      isNew: false,
      readOnly: false,
      disabled: false,
      ...props,
    });
    return shallow(<div>{content.renderMetadata()}</div>).find(GenericDSDetails);
  };

  it('renders the generic dataset read-only for a disabled or read-only host', () => {
    expect(genericDetails({ disabled: true }).prop('readOnly')).toBe(true);
    expect(genericDetails({ readOnly: true }).prop('readOnly')).toBe(true);
  });

  it('keeps the generic dataset editable for an editable host', () => {
    expect(genericDetails({}).prop('readOnly')).toBe(false);
  });

  describe('the template for the analysis kind', () => {
    const kind = 'CHMO:0000593 | 1H nuclear magnetic resonance spectroscopy (1H NMR)';
    const oneH = { id: 1, ols_term_id: 'CHMO:0000593' };
    const nmr = { id: 24, ols_term_id: 'CHMO:0000591' };

    const detailsFor = (state, container = datasetContainer()) => {
      const content = new ContainerDatasetModalContent({
        mode: 'metadata',
        datasetContainer: container,
        element: { type: 'sample' },
        kind,
        onChange: () => {},
      });
      Object.assign(content.state, state);
      return shallow(<div>{content.renderMetadata()}</div>).find(GenericDSDetails);
    };
    const klassFor = (state) => detailsFor(state).prop('klass');
    const newDataset = () => ({ ...datasetContainer(), dataset: null });

    beforeEach(() => UserStore.getState.returns({ dsKlasses: [oneH, nmr] }));

    it('is the one TemplateMatcher picked for the kind', () => {
      expect(klassFor({ templateMatch: { id: 24, olsTermId: 'CHMO:0000591' }, matchedTerm: 'CHMO:0000593' }))
        .toBe(nmr);
    });

    it("is the exact term's one until the match for this kind is in", () => {
      expect(klassFor({})).toBe(oneH);
      expect(klassFor({ templateMatch: { id: 24, olsTermId: 'CHMO:0000591' }, matchedTerm: 'CHMO:0000595' }))
        .toBe(oneH);
    });

    it('builds a new dataset only once the match is in, and on the exact term\'s one if it failed', () => {
      expect(detailsFor({}, newDataset()).prop('genericDS')).toEqual({});
      const matched = detailsFor({ templateMatch: { id: 24, olsTermId: 'CHMO:0000591' }, matchedTerm: 'CHMO:0000593' },
        newDataset());
      expect(matched.prop('klass')).toBe(nmr);
      expect(matched.prop('genericDS')).not.toEqual({});
      expect(detailsFor({ templateMatch: null, matchedTerm: 'CHMO:0000593' }, newDataset()).prop('klass')).toBe(oneH);
    });
  });

  describe('a reply for the kind', () => {
    it('is dropped when the kind changed before it came', async () => {
      const replies = {};
      sinon.stub(GenericDSsFetcher, 'findTemplate').callsFake((term) => new Promise((resolve) => {
        replies[term] = resolve;
      }));
      const content = new ContainerDatasetModalContent({
        mode: 'metadata', datasetContainer: datasetContainer(), element: { type: 'sample' }, onChange: () => {},
        kind: 'CHMO:1000101 | earlier kind',
      });
      content.setState = (state) => Object.assign(content.state, state);

      content.matchTemplate();
      content.props = { ...content.props, kind: 'CHMO:1000102 | current kind' };
      content.matchTemplate();
      replies['CHMO:1000102']({ data: { id: 24, ols_term_id: 'CHMO:0000591' } });
      replies['CHMO:1000101']({ data: { id: 1, ols_term_id: 'CHMO:0000593' } });
      await new Promise((resolve) => { setTimeout(resolve, 0); });

      expect(content.state.matchedTerm).toBe('CHMO:1000102');
      expect(content.state.templateMatch).toEqual({ id: 24, olsTermId: 'CHMO:0000591' });
    });
  });
});
