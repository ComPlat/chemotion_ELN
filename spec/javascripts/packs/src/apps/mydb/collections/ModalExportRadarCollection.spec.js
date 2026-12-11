/* global describe, it, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ModalExportRadarCollection from 'src/apps/mydb/collections/ModalExportRadarCollection';
import MetadataFetcher from 'src/fetchers/MetadataFetcher';
import Metadata from 'src/models/Metadata';

configure({ adapter: new Adapter() });

// The publication metadata is stored as POST /collections/metadata (or the MCP update_collection tool) sent it:
// a creator or contributor can come without affiliations.
describe('ModalExportRadarCollection with people without affiliations', () => {
  afterEach(() => sinon.restore());

  it('lists the creators and contributors', () => {
    const metadata = new Metadata({
      collection_id: 5,
      type: 'metadata',
      metadata: {
        title: 'A collection',
        creators: [{ givenName: 'Ada', familyName: 'Lovelace' }],
        contributors: [{ givenName: 'Charles', familyName: 'Babbage' }],
      },
    });
    // As componentDidMount sets it from MetadataFetcher.fetch, which builds the Metadata model.
    sinon.stub(MetadataFetcher, 'fetch').returns(new Promise(() => {}));
    const wrapper = shallow(
      <ModalExportRadarCollection collectionId={5} onHide={() => {}} editAction={() => {}} />
    );

    expect(() => wrapper.setState({ metadata: metadata.metadata })).not.toThrow();
    const body = wrapper.find('.export-collections-modal').html();
    expect(body).toContain('Lovelace');
    expect(body).toContain('Babbage');
  });
});

// An agent clears a field by writing null into the stored metadata; Metadata keeps null as it is.
describe('ModalExportRadarCollection with fields stored as null', () => {
  afterEach(() => sinon.restore());

  ['title', 'subjectAreas', 'creators', 'rightsHolders', 'rights'].forEach((field) => {
    it(`opens with ${field} null and keeps the publish button disabled`, () => {
      const metadata = new Metadata({
        collection_id: 5,
        type: 'metadata',
        metadata: {
          title: 'A collection',
          subjectAreas: [{ controlledSubjectAreaName: 'CHEMISTRY' }],
          creators: [{ givenName: 'Ada', familyName: 'Lovelace' }],
          rightsHolders: ['KIT'],
          rights: [{ controlledRights: 'CC_BY_4_0_ATTRIBUTION' }],
          [field]: null,
        },
      });
      sinon.stub(MetadataFetcher, 'fetch').returns(new Promise(() => {}));
      const wrapper = shallow(
        <ModalExportRadarCollection collectionId={5} onHide={() => {}} editAction={() => {}} />
      );

      expect(() => wrapper.setState({ metadata: metadata.metadata })).not.toThrow();
      expect(wrapper.instance().isDisabled()).toBe(true);
    });
  });
});

// A keyword or rights holder stored as an object instead of a string (as an agent may write it).
describe('ModalExportRadarCollection with list entries that are not strings', () => {
  afterEach(() => sinon.restore());

  it('lists keywords and rights holders stored as objects', () => {
    const metadata = new Metadata({
      collection_id: 5,
      type: 'metadata',
      metadata: { title: 'A collection', keywords: [{ keyword: 'nmr' }], rightsHolders: [{ name: 'KIT' }] },
    });
    sinon.stub(MetadataFetcher, 'fetch').returns(new Promise(() => {}));
    const wrapper = shallow(
      <ModalExportRadarCollection collectionId={5} onHide={() => {}} editAction={() => {}} />
    );

    expect(() => wrapper.setState({ metadata: metadata.metadata })).not.toThrow();
    const body = wrapper.find('.export-collections-modal').html();
    expect(body).toContain('nmr');
    expect(body).toContain('KIT');
  });
});
