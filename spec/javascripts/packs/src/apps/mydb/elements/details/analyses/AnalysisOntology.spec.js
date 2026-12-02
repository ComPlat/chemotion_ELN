import React from 'react';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import { Button } from 'react-bootstrap';
// Initialize the existing circular model imports before loading analysis components.
import 'src/stores/mobx/RootStore';
import Container from 'src/models/Container';
import ContainerComponent from 'src/components/container/ContainerComponent';
import OlsTreeSelect from 'src/components/OlsComponent';
import { UploadField, FolderDropzone } from 'src/apps/mydb/elements/details/analyses/UploadField';
import { AdvancedAnalysesList } from 'src/apps/mydb/elements/details/analyses/AdvancedComponents';
import { FileContainer, ZipFileContainer } from 'src/apps/mydb/elements/details/analyses/FileManager';

configure({ adapter: new Adapter() });

const kind = 'NCIT:C18639 | Quantitative Autoradiography';

const createElement = () => {
  const container = Container.init();
  return { container, analysesContainers: () => container.children };
};

const createFile = (name) => {
  const file = new File(['test data'], name, { type: 'text/plain' });
  file.isFile = true;
  return new FileContainer(file);
};

describe('Analysis source ontology', () => {
  let wrapper;

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    sinon.restore();
  });

  it('updates and clears the source through the normal editor callback', () => {
    const container = Container.buildAnalysis();
    const onChange = sinon.spy((updated) => wrapper.setProps({ container: updated }));
    wrapper = shallow(<ContainerComponent container={container} rootContainer={Container.init()} onChange={onChange} />);

    wrapper.find(OlsTreeSelect).prop('onSelectChange')(kind, 'chmo', 'bao');
    expect(container.serialize().extended_metadata).toMatchObject({ kind, kind_ontology: 'bao' });
    expect(wrapper.find(OlsTreeSelect).prop('selectedOntology')).toBe('bao');

    wrapper.find(OlsTreeSelect).prop('onSelectChange')('CHEBI:16646 | carbohydrate', 'chmo', 'chmo');
    expect(container.extended_metadata.kind_ontology).toBe('chmo');

    wrapper.find(OlsTreeSelect).prop('onSelectChange')('', 'chmo', '');
    expect(container.extended_metadata.kind_ontology).toBe('');
    sinon.assert.calledThrice(onChange);
  });

  const uploadModes = [
    ['one zipped dataset', 0, 1],
    ['one analysis per file', 1, 2],
    ['multiple datasets in one analysis', 2, 1],
  ];

  uploadModes.forEach(([mode, buttonIndex, count]) => {
    it(`preserves the source for basic uploads with ${mode}`, async () => {
      const element = createElement();
      const files = [createFile('first.txt'), createFile('second.txt')];
      sinon.stub(ZipFileContainer.prototype, 'getFile').resolves(files[0].file);
      wrapper = shallow(<UploadField element={element} setElement={sinon.spy()} />);
      wrapper.find(OlsTreeSelect).prop('onSelectChange')(kind, 'chmo', 'bao');
      wrapper.find(FolderDropzone).prop('handleChange')(files);

      const buttons = wrapper.find('UploadButton').dive();
      await buttons.find(Button).at(buttonIndex).prop('onClick')();
      buttons.unmount();

      const analyses = element.analysesContainers()[0].children;
      expect(analyses).toHaveLength(count);
      analyses.forEach((analysis) => {
        expect(analysis.serialize().extended_metadata).toMatchObject({ kind, kind_ontology: 'bao' });
      });
    });
  });

  it('preserves the source when a single file is added automatically', () => {
    const element = createElement();
    wrapper = shallow(<UploadField element={element} setElement={sinon.spy()} />);
    wrapper.find(OlsTreeSelect).prop('onSelectChange')(kind, 'chmo', 'bao');

    wrapper.find(FolderDropzone).prop('handleChange')([createFile('single.txt')]);

    expect(element.analysesContainers()[0].children[0].extended_metadata)
      .toMatchObject({ kind, kind_ontology: 'bao' });
  });

  it('clears a previous source before creating another analysis from an upload', () => {
    const element = createElement();
    wrapper = shallow(<UploadField element={element} setElement={sinon.spy()} />);
    wrapper.find(OlsTreeSelect).prop('onSelectChange')(kind, 'chmo', 'bao');
    wrapper.find(OlsTreeSelect).prop('onSelectChange')('', 'chmo', '');

    wrapper.find(FolderDropzone).prop('handleChange')([createFile('single.txt')]);

    expect(element.analysesContainers()[0].children[0].extended_metadata.kind_ontology).toBe('');
  });

  it('preserves advanced-upload provenance when the configured analysis is executed', async () => {
    const element = createElement();
    const file = createFile('advanced.txt');
    const setAnalContainer = (analyses) => wrapper.setProps({ analContainerList: analyses });
    const setElement = (update) => update(element);
    wrapper = shallow(
      <AdvancedAnalysesList
        handleClose={sinon.spy()}
        setConsumedPaths={sinon.spy()}
        listedFiles={[file]}
        setElement={setElement}
        analContainerList={[]}
        setAnalContainer={setAnalContainer}
      />
    );
    wrapper.find(Button).at(0).prop('onClick')();
    let analysis = wrapper.find('AnalysisListItem').dive();
    analysis.find(OlsTreeSelect).prop('onSelectChange')(kind, 'chmo', 'bao');
    analysis.unmount();
    analysis = wrapper.find('AnalysisListItem').dive();
    analysis.find('DatasetListItem').prop('setDroppedPaths')([file.key]);
    analysis.unmount();

    wrapper.find(Button).at(1).prop('onClick')();
    await Promise.resolve();

    expect(element.analysesContainers()[0].children[0].serialize().extended_metadata)
      .toMatchObject({ kind, kind_ontology: 'bao' });
  });
});
