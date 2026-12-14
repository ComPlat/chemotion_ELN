/* global describe, it */
import expect from 'expect';
import GenericEl from 'src/models/GenericEl';
import GenericElDetailsContainers from 'src/components/generic/GenericElDetailsContainers';

// POST /api/v1/generic_elements takes container null and saves the element without root container. The details
// render the spectra viewer, which lists the datasets of the element, when such an element is opened.
describe('GenericEl#analysesContainers of an element without container', () => {
  it('gives no analyses, analysis or dataset containers', () => {
    const element = new GenericEl({ id: 5, type: 'gentest', container: null });
    expect(element.analysesContainers()).toEqual([]);
    expect(element.analysisContainers()).toEqual([]);
    expect(element.datasetContainers()).toEqual([]);
  });
});

describe('GenericElDetailsContainers#handleAdd for an element without container', () => {
  it('gives the element a root container with the new analysis', () => {
    const element = new GenericEl({ id: 5, type: 'gentest', container: null });
    let changed = null;
    const self = {
      props: { genericEl: element, handleElChanged: (el) => { changed = el; } },
      handleAccordionOpen: () => {},
    };
    GenericElDetailsContainers.prototype.handleAdd.call(self);
    expect(changed).toBe(element);
    expect(element.container.container_type).toEqual('root');
    expect(element.analysisContainers().length).toEqual(1);
  });
});
