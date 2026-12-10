/* global describe, it */
import expect from 'expect';
import Reaction from 'src/models/Reaction';

// ReactionEntity sends container null below detail level 10, and older rows can have no container. The variations
// tab reads the analyses of the reaction.
describe('Element#analysesContainers of an element without container', () => {
  it('gives no analyses', () => {
    const reaction = new Reaction({ id: 5, type: 'reaction', container: null });
    expect(reaction.analysesContainers()).toEqual([]);
    expect(reaction.analysisContainers()).toEqual([]);
  });
});
