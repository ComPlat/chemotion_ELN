import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore before the components, see ElementCollectionLabels.spec.js.
import 'src/stores/mobx/RootStore';
import Metadata from 'src/models/Metadata';
import MetadataGeneral from 'src/components/metadata/MetadataGeneral';
import MetadataRightsList from 'src/components/metadata/MetadataRightsList';
import MetadataCreators from 'src/components/metadata/MetadataCreators';

Enzyme.configure({ adapter: new Adapter() });

const noop = () => {};
const mountWith = (Component, metadata) => mount(
  <Component metadata={metadata} onAdd={noop} onChange={noop} onRemove={noop} />
);

// The metadata of a collection is stored as the API (or an agent) sent it; a list given as a single value, e.g.
// keywords as one string, must not break the metadata form.
describe('Metadata with single values where lists are expected', () => {
  const stored = {
    title: 'Screening 2026',
    keywords: 'catalysis, screening',
    subjectAreas: { controlledSubjectAreaName: 'Chemistry' },
    rights: { rights: 'CC BY 4.0' },
    creators: [{ givenName: 'Ada', familyName: 'Lovelace', affiliations: 'KIT' }],
  };

  it('shows them as a list of one', () => {
    const { metadata } = new Metadata({ type: 'metadata', collection_id: 1, metadata: { ...stored } });

    const general = mountWith(MetadataGeneral, metadata);
    expect(general.find('input[type="text"]').map((input) => input.prop('value')))
      .toContain('catalysis, screening');
    general.unmount();

    mountWith(MetadataRightsList, metadata).unmount();
    mountWith(MetadataCreators, metadata).unmount();
    expect(metadata.creators[0].affiliations).toEqual(['KIT']);
  });

  it('adds a keyword after a single stored one', () => {
    const element = new Metadata({ type: 'metadata', collection_id: 1, metadata: { ...stored } });

    element.add('keywords');

    expect(element.metadata.keywords).toEqual(['catalysis, screening', '']);
  });

  it('keeps lists and missing lists as they are', () => {
    const { metadata } = new Metadata({
      type: 'metadata', collection_id: 1, metadata: { keywords: ['a'], creators: [{ givenName: 'Ada' }] }
    });

    expect([metadata.keywords, metadata.rights, metadata.creators]).toEqual([['a'], undefined, [{ givenName: 'Ada' }]]);
  });
});
