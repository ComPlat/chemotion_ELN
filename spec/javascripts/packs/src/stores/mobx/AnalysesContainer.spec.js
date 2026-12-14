/* global describe, it */
import expect from 'expect';
// RootStore before the stores, see ElementCollectionLabels.spec.js.
// eslint-disable-next-line no-unused-vars
import { StoreContext } from 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import { SequenceBasedMacromoleculeSamplesStore } from 'src/stores/mobx/SequenceBasedMacromoleculeSamplesStore';
import DeviceDescription from 'src/models/DeviceDescription';
import SequenceBasedMacromoleculeSample from 'src/models/SequenceBasedMacromoleculeSample';

// The API stores the container as sent: a root container without children (container {}) has no analyses
// container to add an analysis to.
describe('adding an analysis to an element whose root container has no analyses container', () => {
  it('adds it to a device description', () => {
    const store = DeviceDescriptionsStore.create({});
    const element = DeviceDescription.buildEmpty(1);
    element.container = { container_type: 'root', children: [] };
    store.setDeviceDescription(element, true);
    expect(() => store.addEmptyAnalysisContainer()).not.toThrow();
    expect(store.device_description.container.children[0].children.length).toEqual(1);
  });

  it('adds it to a sequence based macromolecule sample', () => {
    const store = SequenceBasedMacromoleculeSamplesStore.create({});
    const element = SequenceBasedMacromoleculeSample.buildEmpty(1);
    element.container = { container_type: 'root' };
    store.setSequenceBasedMacromoleculeSample(element, true);
    expect(() => store.addEmptyAnalysisContainer()).not.toThrow();
    expect(store.sequence_based_macromolecule_sample.container.children[0].children.length).toEqual(1);
  });
});
