import Element from 'src/models/Element';

import { rootStore } from 'src/stores/mobx/RootStore';
import UIStore from 'src/stores/alt/stores/UIStore';

// The fields of the metadata that the form shows as lists. The metadata is stored as the API (or an agent) sent it;
// a single value given where a list is expected (e.g. keywords as one string) is shown as a list of one, and null
// entries of a list are left out.
const LIST_FIELDS = [
  'subjectAreas', 'keywords', 'creators', 'contributors', 'alternateIdentifiers', 'relatedIdentifiers',
  'rightsHolders', 'rights', 'fundingReferences',
];
const PERSON_FIELDS = ['creators', 'contributors'];
const asList = (value) => {
  if (value === undefined || value === null) { return value; }
  return (Array.isArray(value) ? value : [value]).filter((item) => item !== null && item !== undefined);
};

export default class Metadata extends Element {
  constructor(args) {
    super(args);
    const { metadata } = this;
    if (!metadata || typeof metadata !== 'object') { return; }

    LIST_FIELDS.forEach((field) => { metadata[field] = asList(metadata[field]); });
    PERSON_FIELDS.forEach((field) => {
      (metadata[field] || []).forEach((person) => {
        // eslint-disable-next-line no-param-reassign
        if (person && typeof person === 'object') { person.affiliations = asList(person.affiliations); }
      });
    });
  }

  static buildEmpty(collection_id) {
    const { currentCollection } = UIStore.getState();
    const { currentUser } = rootStore.userStore;

    const metadata = new Metadata({
      collection_id,
      type: 'metadata',
      metadata: {}
    });

    // IDs may be number (API/store) or string (route params); coerce before compare.
    if (currentCollection && Number(currentCollection.id) === Number(collection_id)) {
      metadata.metadata.title = currentCollection.label;
    }

    if (currentUser) {
      metadata.metadata.creators = [];
      metadata.metadata.creators.push({
        givenName: currentUser.first_name,
        familyName: currentUser.last_name,
        orcid: '',
        affiliations: [{
          affiliation: ''
        }]
      });
    }

    return metadata;
  }

  add(field, index, subfield) {
    if (field === 'keywords') {
      this.addKeyword();
    } else if (field === 'subjectAreas') {
      this.addSubjectAreas();
    } else if (field === 'creators') {
      if (subfield === 'affiliations') {
        this.addAffiliation('creators', index);
      } else {
        this.addCreator();
      }
    } else if (field === 'contributors') {
      if (subfield === 'affiliations') {
        this.addAffiliation('contributors', index);
      } else {
        this.addContributor();
      }
    } else if (field === 'alternateIdentifiers') {
      this.addAlternateIdentifier();
    } else if (field === 'relatedIdentifiers') {
      this.addRelatedIdentifier();
    } else if (field === 'rightsHolders') {
      this.addRightsHolder();
    } else if (field === 'rights') {
      this.addRights();
    } else if (field === 'fundingReferences') {
      this.addFundingReferences();
    }
  }

  addKeyword() {
    if (this.metadata.keywords === undefined) {
      this.metadata.keywords = [];
    }

    this.metadata.keywords.push('');
  }

  addSubjectAreas() {
    if (this.metadata.subjectAreas === undefined) {
      this.metadata.subjectAreas = [];
    }

    this.metadata.subjectAreas.push({
      controlledSubjectAreaName: ''
    });
  }

  addCreator() {
    if (this.metadata.creators === undefined) {
      this.metadata.creators = [];
    }

    this.metadata.creators.push({
      givenName: '',
      familyName: '',
      orcid: '',
      affiliations: [{
        affiliation: ''
      }]
    });
  }

  addContributor() {
    if (this.metadata.contributors === undefined) {
      this.metadata.contributors = [];
    }

    this.metadata.contributors.push({
      givenName: '',
      familyName: '',
      orcid: '',
      affiliations: [{
        affiliation: ''
      }]
    });
  }

  addAffiliation(field, index) {
    if (this.metadata[field] === undefined) {
      this.metadata[field] = [];
    }

    this.metadata[field][index].affiliations.push({
      affiliation: ''
    });
  }

  addAlternateIdentifier() {
    if (this.metadata.alternateIdentifiers === undefined) {
      this.metadata.alternateIdentifiers = [];
    }

    this.metadata.alternateIdentifiers.push({
      value: '',
      alternateIdentifierType: ''
    });
  }

  addRelatedIdentifier() {
    if (this.metadata.relatedIdentifiers === undefined) {
      this.metadata.relatedIdentifiers = [];
    }

    this.metadata.relatedIdentifiers.push({
      value: '',
      relatedIdentifierType: '',
      relationType: ''
    });
  }

  addRightsHolder() {
    if (this.metadata.rightsHolders === undefined) {
      this.metadata.rightsHolders = [];
    }

    this.metadata.rightsHolders.push('');
  }

  addRights() {
    if (this.metadata.rights === undefined) {
      this.metadata.rights = [];
    }

    this.metadata.rights.push({
      controlledRights: '',
      additionalRights: ''
    });
  }

  addFundingReferences() {
    if (this.metadata.fundingReferences === undefined) {
      this.metadata.fundingReferences = [];
    }

    this.metadata.fundingReferences.push({
      funderName: '',
      funderIdentifier: '',
      funderIdentifierType: '',
      awardNumber: '',
      awardURI: '',
      awardTitle: ''
    });
  }

  change(value, field, index, subfield, subindex, subsubfield) {
    if (subsubfield !== undefined) {
      // e.g. metadata.creators[0].affiliations[0].affiliaton
      if (this.metadata[field][index][subfield] === undefined) {
        this.metadata[field][index][subfield] = [{}];
      }
      this.metadata[field][index][subfield][subindex][subsubfield] = value;
    } else if (subindex !== undefined) {
      // e.g. ?
      if (this.metadata[field][index][subfield] === undefined) {
        this.metadata[field][index][subfield] = [];
      }
      this.metadata[field][index][subfield][subindex] = value;
    } else if (subfield !== undefined) {
      // e.g. metadata.creators[0].givenName
      this.metadata[field][index][subfield] = value;
    } else if (index !== undefined) {
      // e.g. metadata.keywords[0]
      this.metadata[field][index] = value;
    } else if (field !== undefined) {
      // e.g. metadata.title
      this.metadata[field] = value;
    }
  }

  remove(field, index, subfield, subindex) {
    if (subindex !== undefined) {
      // e.g. metadata.creators[0].affiliations[0]
      const values = [...this.metadata[field][index][subfield]];
      values.splice(subindex, 1);
      this.metadata[field][index][subfield] = values;
    } else if (index !== undefined) {
      // e.g. metadata.keywords[0]
      const values = [...this.metadata[field]];
      values.splice(index, 1);
      this.metadata[field] = values;
    }
  }

  serialize() {
    return {
      collection_id: this.collection_id,
      metadata: this.metadata
    };
  }

  title() {
    // for the details tab
    return 'Metadata';
  }
}
