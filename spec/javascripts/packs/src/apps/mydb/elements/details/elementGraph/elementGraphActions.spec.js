import expect from 'expect';
import sinon from 'sinon';
// Initialize the existing circular model imports before loading routesUtils.
import 'src/stores/mobx/RootStore';
import * as routesUtils from 'src/utilities/routesUtils';
import { openNode, canRecenter } from 'src/apps/mydb/elements/details/elementGraph/elementGraphActions';

describe('elementGraphActions', () => {
  let navigate;
  let originalWindow;
  let open;

  beforeEach(() => {
    navigate = sinon.stub(routesUtils, 'aviatorNavigation');
    open = sinon.stub();
    originalWindow = global.window;
    global.window = Object.assign(global.window || {}, { open });
  });

  afterEach(() => {
    navigate.restore();
    global.window = originalWindow;
  });

  describe('openNode', () => {
    it('navigates to a sample', () => {
      openNode({ id: 'sample:1', type: 'sample', element_id: 1 });
      expect(navigate.calledOnceWithExactly('sample', 1, true, true)).toBe(true);
    });

    it('uses klass_name for generic elements', () => {
      openNode({ id: 'element:5', type: 'element', element_id: 5, klass_name: 'mof' });
      expect(navigate.calledOnceWithExactly('mof', 5, true, true)).toBe(true);
    });

    it('opens a literature DOI in a new tab', () => {
      openNode({ id: 'literature:3', type: 'literature', element_id: 3, doi: '10.1000/xyz', url: null });
      expect(open.calledOnceWithExactly('https://doi.org/10.1000/xyz', '_blank', 'noopener,noreferrer')).toBe(true);
      expect(navigate.called).toBe(false);
    });

    it('prefers the literature url', () => {
      openNode({ id: 'literature:3', type: 'literature', url: 'https://example.org', doi: '10.1/x' });
      expect(open.firstCall.args[0]).toBe('https://example.org');
    });

    it('does nothing for restricted or root nodes', () => {
      openNode({ id: 'sample:1', type: 'sample', element_id: 1, restricted: true });
      openNode({ id: 'sample:2', type: 'sample', element_id: 2, isRoot: true });
      expect(navigate.called).toBe(false);
      expect(open.called).toBe(false);
    });
  });

  describe('canRecenter', () => {
    it('allows the six root types only, not root or restricted', () => {
      expect(canRecenter({ type: 'sample' })).toBe(true);
      expect(canRecenter({ type: 'element' })).toBe(true);
      expect(canRecenter({ type: 'literature' })).toBe(false);
      expect(canRecenter({ type: 'vessel' })).toBe(false);
      expect(canRecenter({ type: 'sample', isRoot: true })).toBe(false);
      expect(canRecenter({ type: 'sample', restricted: true })).toBe(false);
    });
  });
});
