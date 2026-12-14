import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore before the components, see ElementCollectionLabels.spec.js.
import 'src/stores/mobx/RootStore';
import Metadata from 'src/models/Metadata';
import MetadataGeneral from 'src/components/metadata/MetadataGeneral';
import MetadataCreators from 'src/components/metadata/MetadataCreators';

Enzyme.configure({ adapter: new Adapter() });

const noop = () => {};

// The metadata of a collection is stored as POST /collections/metadata or MCP update_collection sent it, so a list
// can hold null entries.
describe('Metadata with null entries in its lists', () => {
  const metadata = () => new Metadata({
    collection_id: 1,
    type: 'metadata',
    metadata: {
      title: 'Screening',
      subjectAreas: [null, { controlledSubjectAreaName: 'CHEMISTRY' }],
      creators: [null, { givenName: 'Ada', familyName: 'Lovelace', affiliations: [null] }],
    },
  }).metadata;

  it('shows the general form and the creators', () => {
    [MetadataGeneral, MetadataCreators].forEach((Component) => {
      expect(() => mount(<Component metadata={metadata()} onAdd={noop} onChange={noop} onRemove={noop} />).unmount())
        .not.toThrow();
    });
  });
});
