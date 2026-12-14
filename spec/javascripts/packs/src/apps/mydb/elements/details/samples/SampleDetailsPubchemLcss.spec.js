/* global describe, it */
import expect from 'expect';
import sinon from 'sinon';

// eslint-disable-next-line no-unused-vars
import ElementStore from 'src/stores/alt/stores/ElementStore';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import Sample from 'src/models/Sample';

// The PubChem LCSS record of a molecule is stored as PubChem sent it; a record can cite the ECHA without having a
// "Safety and Hazards" or "Hazards Identification" section. The sample header shows the hazards of the record.
describe('SampleDetails#sampleInfo with a PubChem LCSS record without hazard sections', () => {
  it('shows the header without hazards', () => {
    const sample = new Sample({
      id: 1, short_label: 'S-1', molecule: { id: 2 }, decoupled: false, xref: {}, container: null,
      pubchem_tag: {
        pubchem_cid: 7,
        pubchem_lcss: {
          Record: {
            Reference: [{ SourceName: 'European Chemicals Agency (ECHA)', ReferenceNumber: 3 }],
            Section: [{ TOCHeading: 'Identity', Section: [] }],
          },
        },
      },
    });
    const self = {
      state: { showInchikey: true },
      sampleAverageMW: sinon.stub(),
      sampleExactMW: sinon.stub(),
      moleculeCas: sinon.stub(),
      svgOrLoading: sinon.stub(),
      toggleInchi: sinon.stub(),
    };
    expect(() => SampleDetails.prototype.sampleInfo.call(self, sample)).not.toThrow();
  });
});
