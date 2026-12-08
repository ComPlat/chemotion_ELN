import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import SampleFactory from 'factories/SampleFactory';
import CopyButton from 'src/components/common/CopyButton';

configure({ adapter: new Adapter() });

describe('SampleDetails chemical identifiers', () => {
  let sample;
  let instance;

  const identifierInput = () => shallow(instance.chemicalIdentifierInput(sample));

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.can_update = true;
    sample.molfile = 'retained molfile';
    sample.molecule = {
      inchikey: 'VNWKTOKETHGBQD-UHFFFAOYSA-N',
      inchistring: 'InChI=1S/CH4/h1H4',
      cano_smiles: 'C',
    };
    sample.sample_details = {
      other_detail: 'retained',
      mof: {
        mofid: 'C MOFid-v1.pcu.cat0.mofidwrapper0.1.0;structure',
        mofkey: 'Cu.TEST.MOFkey-v1.pcu.NO_REF',
        topology: 'pcu',
      },
    };
    instance = new SampleDetails({ sample });
    // Exercise the identifier handlers without mounting unrelated sample tabs and stores.
    sinon.stub(instance, 'setState').callsFake((update, callback) => {
      const patch = typeof update === 'function' ? update(instance.state) : update;
      instance.state = { ...instance.state, ...patch };
      if (callback) callback();
    });
  });

  afterEach(() => sinon.restore());

  it('cycles all MOF identifiers and sends the selected full value to Copy', () => {
    const identifiers = [
      ['MOF identifier', sample.sample_details.mof.mofid],
      ['MOF Key', sample.sample_details.mof.mofkey],
      ['InChI', sample.molecule_inchistring],
      ['InChIKey', sample.molecule_inchikey || ''],
    ];
    identifiers.forEach(([label, value]) => {
      const wrapper = identifierInput();
      expect(wrapper.find('Button').text()).toBe(label);
      expect(wrapper.find('FormControl').prop('value')).toBe(value);
      expect(wrapper.find(CopyButton).prop('text')).toBe(value || ' ');
      wrapper.find('Button').simulate('click');
      wrapper.unmount();
    });
    expect(identifierInput().find('Button').text()).toBe('MOF identifier');
  });

  it('displays empty MOF values before any CIF analysis exists', () => {
    sample.sample_details = null;
    expect(identifierInput().find('FormControl').prop('value')).toBe('');
    instance.toggleIdentifier();
    expect(identifierInput().find('FormControl').prop('value')).toBe('');
  });

  it('keeps all four identifiers read-only even when the sample can be updated', () => {
    [0, 1, 2, 3].forEach((index) => {
      instance.state.identifierIndex = index;
      const wrapper = identifierInput();
      expect(wrapper.find('FormControl').prop('readOnly')).toBe(true);
      expect(wrapper.find('FormControl').prop('disabled')).toBe(true);
      expect(wrapper.find('FormControl').prop('onChange')).toBe(undefined);
    });
  });

  it('prevents MOF Key edits for a read-only sample while retaining Copy', () => {
    sample.can_update = false;
    instance.toggleIdentifier();
    const previousDetails = sample.sample_details;
    const wrapper = identifierInput();
    expect(wrapper.find('FormControl').prop('readOnly')).toBe(true);
    expect(wrapper.find('FormControl').prop('disabled')).toBe(true);
    expect(sample.sample_details).toBe(previousDetails);
    expect(wrapper.find(CopyButton).prop('text')).toBe(previousDetails.mof.mofkey);
  });

  ['MOF', 'Micromolecule'].forEach((sampleType) => {
    it(`refreshes the displayed and copied ${sampleType} InChI when the molecule changes`, () => {
      sample.sample_type = sampleType;
      instance.state.identifierIndex = sample.isMof() ? 2 : 0;
      [null, { inchistring: 'InChI=1S/H2O/h1H2' }, { inchistring: 'InChI=1S/H3N/h1H3' }].forEach((molecule) => {
        sample.molecule = molecule;
        instance.handleSampleChanged(sample);
        const wrapper = identifierInput();
        expect(wrapper.find('FormControl').prop('value')).toBe(molecule?.inchistring || '');
        expect(wrapper.find(CopyButton).prop('text')).toBe(molecule?.inchistring || ' ');
        wrapper.unmount();
      });
    });

    it(`hides the ${sampleType} SMILES and Molfile rows without altering their data`, () => {
      sample.sample_type = sampleType;
      const previousMolfile = sample.molfile;
      const previousSmiles = sample.molecule_cano_smiles;
      const smiles = sinon.spy(instance, 'moleculeCanoSmiles');
      const molfile = sinon.spy(instance, 'moleculeMolfile');
      shallow(instance.chemicalIdentifiersItem(sample));
      expect(smiles.called).toBe(false);
      expect(molfile.called).toBe(false);
      expect(sample.molfile).toBe(previousMolfile);
      expect(sample.molecule_cano_smiles).toBe(previousSmiles);
    });
  });

  it('retains the two-state InChI switch for ordinary samples', () => {
    sample.sample_type = 'Micromolecule';
    expect(identifierInput().find('Button').text()).toBe('InChI');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('InChIKey');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('InChI');
  });

  it('keeps the switch valid when changing from MOF to another sample type', () => {
    instance.state.identifierIndex = 3;
    sample.sample_type = 'Micromolecule';
    expect(identifierInput().find('Button').text()).toBe('InChIKey');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('InChI');
  });
});
