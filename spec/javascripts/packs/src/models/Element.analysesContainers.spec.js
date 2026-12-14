/* global describe, it */
import expect from 'expect';
import Reaction from 'src/models/Reaction';
import Sample from 'src/models/Sample';

// ReactionEntity sends container null below detail level 10, and older rows can have no container. The variations
// tab reads the analyses of the reaction.
describe('Element#analysesContainers of an element without container', () => {
  it('gives no analyses', () => {
    const reaction = new Reaction({ id: 5, type: 'reaction', container: null });
    expect(reaction.analysesContainers()).toEqual([]);
    expect(reaction.analysisContainers()).toEqual([]);
  });
});

// POST /api/v1/samples (and the other element endpoints) with a container that has no children saves a root
// container without an analyses container; the analyses tab adds one when it opens.
describe('Element#analysesContainers of an element whose root container has no children', () => {
  const sample = () => new Sample({
    id: 6, type: 'sample', container: { id: 7, container_type: 'root', children: [] },
  });

  it('adds an empty analyses container', () => {
    const element = sample();
    expect(() => element.analysesContainers()).not.toThrow();
    const analyses = element.analysesContainers();
    expect(analyses.length).toEqual(1);
    expect(analyses[0].container_type).toEqual('analyses');
    expect(analyses[0].children).toEqual([]);
    expect(analyses[0].is_new).toEqual(true);
    expect(element.analysisContainers()).toEqual([]);
  });
});
