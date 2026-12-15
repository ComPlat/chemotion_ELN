import expect from 'expect';
import sinon from 'sinon';
import {
  exportFileName, graphImageOptions, exportGraph,
} from 'src/apps/mydb/elements/details/elementGraph/elementGraphExport';

const node = (x, y, w = 100, h = 50) => ({
  id: `${x}-${y}`, position: { x, y }, width: w, height: h, positionAbsolute: { x, y },
});

describe('elementGraphExport', () => {
  describe('exportFileName', () => {
    it('sanitizes the label', () => {
      expect(exportFileName('MS-1 / a:b', 'png')).toEqual('element-graph-MS-1_a_b.png');
    });
    it('falls back without a label', () => {
      expect(exportFileName('', 'pdf')).toEqual('element-graph.pdf');
      expect(exportFileName(null, 'svg')).toEqual('element-graph.svg');
      expect(exportFileName('///', 'svg')).toEqual('element-graph.svg');
    });
  });

  describe('graphImageOptions', () => {
    it('fits all nodes and returns a transform', () => {
      const opts = graphImageOptions([node(0, 0), node(300, 100)]);
      expect(opts.width).toBeGreaterThan(400);
      expect(opts.height).toBeGreaterThan(150);
      expect(opts.transform).toMatch(/^translate\(.+px, .+px\) scale\(.+\)$/);
    });
    it('caps the long side at 4000 px', () => {
      const opts = graphImageOptions([node(0, 0), node(20000, 100)]);
      expect(Math.max(opts.width, opts.height)).toBeLessThanOrEqual(4000);
    });
  });

  describe('exportGraph', () => {
    const nodes = [node(0, 0), node(300, 100)];
    const el = {};
    let deps;
    beforeEach(() => {
      const pdf = { addImage: sinon.stub(), save: sinon.stub() };
      deps = {
        toPng: sinon.stub().resolves('data:png'),
        toSvg: sinon.stub().resolves('data:svg'),
        jsPDF: sinon.stub().returns(pdf),
        download: sinon.stub(),
        pdf,
      };
    });

    it('exports png with a white background and the full-graph transform', async () => {
      await exportGraph(el, nodes, 'png', 'a.png', deps);
      const [target, options] = deps.toPng.firstCall.args;
      expect(target).toBe(el);
      expect(options.backgroundColor).toEqual('#ffffff');
      expect(options.style.transform).toMatch(/scale/);
      expect(deps.download.calledWith('data:png', 'a.png')).toBe(true);
      expect(deps.toSvg.called).toBe(false);
    });

    it('exports svg', async () => {
      await exportGraph(el, nodes, 'svg', 'a.svg', deps);
      expect(deps.download.calledWith('data:svg', 'a.svg')).toBe(true);
      expect(deps.toPng.called).toBe(false);
    });

    it('exports pdf with a page sized to the image', async () => {
      await exportGraph(el, nodes, 'pdf', 'a.pdf', deps);
      const { width, height } = graphImageOptions(nodes);
      const cfg = deps.jsPDF.firstCall.args[0];
      expect(cfg.format).toEqual([width, height]);
      expect(cfg.orientation).toEqual('landscape');
      expect(deps.pdf.addImage.calledWith('data:png', 'PNG', 0, 0, width, height)).toBe(true);
      expect(deps.pdf.save.calledWith('a.pdf')).toBe(true);
    });

    it('rejects unknown formats and a missing element', async () => {
      await expect(exportGraph(el, nodes, 'gif', 'a', deps)).rejects.toThrow();
      await expect(exportGraph(null, nodes, 'png', 'a', deps)).rejects.toThrow();
    });
  });
});
