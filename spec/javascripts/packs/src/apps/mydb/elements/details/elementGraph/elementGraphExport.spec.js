import expect from 'expect';
import sinon from 'sinon';
import {
  exportFileName, graphImageOptions, exportGraph, exportFilter, pickFontUrl, iconFontEmbedCSS, iconFontFamilies,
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
        fontEmbedCSS: sinon.stub().resolves('@font-face {}'),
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

    it('embeds the icon font and filters node controls', async () => {
      await exportGraph(el, nodes, 'png', 'a.png', deps);
      const [, options] = deps.toPng.firstCall.args;
      expect(options.fontEmbedCSS).toEqual('@font-face {}');
      expect(options.filter).toBe(exportFilter);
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
      expect(deps.pdf.addImage.calledWith('data:png', 'PNG', 0, 0, width, height, undefined, 'FAST')).toBe(true);
      expect(deps.pdf.save.calledWith('a.pdf')).toBe(true);
    });

    it('rejects unknown formats and a missing element', async () => {
      await expect(exportGraph(el, nodes, 'gif', 'a', deps)).rejects.toThrow();
      await expect(exportGraph(null, nodes, 'png', 'a', deps)).rejects.toThrow();
    });
  });

  describe('exportFilter', () => {
    const el = (tagName, classes = []) => ({ tagName, classList: { contains: (c) => classes.includes(c) } });
    it('drops buttons and handles, keeps the rest', () => {
      expect(exportFilter(el('BUTTON'))).toBe(false);
      expect(exportFilter(el('DIV', ['react-flow__handle']))).toBe(false);
      expect(exportFilter(el('DIV', ['element-graph-node']))).toBe(true);
      expect(exportFilter({ nodeType: 3 })).toBe(true);
    });
  });

  describe('pickFontUrl', () => {
    const src = 'url("f.eot?#iefix") format("embedded-opentype"), url("f.woff2?v=4.7.0") format("woff2"), '
      + 'url(f.woff) format("woff"), url("f.ttf") format("truetype")';
    it('prefers woff2', () => {
      expect(pickFontUrl(src)).toEqual({ url: 'f.woff2?v=4.7.0', mime: 'font/woff2' });
    });
    it('falls back to woff, and to null', () => {
      expect(pickFontUrl('url(f.woff) format("woff")')).toEqual({ url: 'f.woff', mime: 'font/woff' });
      expect(pickFontUrl('url(f.eot)')).toBe(null);
    });
  });

  describe('iconFontFamilies', () => {
    it('collects the font families of the icons', () => {
      const root = document.createElement('div');
      root.innerHTML = '<i style="font-family: chemstrap-icons, sans-serif"></i><span>x</span>';
      const families = iconFontFamilies(root);
      expect(families.has('chemstrap-icons')).toBe(true);
      expect(iconFontFamilies(null).size).toBe(0);
    });
  });

  describe('iconFontEmbedCSS', () => {
    const fontRule = (family, src) => ({
      type: 5,
      style: { getPropertyValue: (p) => ({ 'font-family': family, src }[p]) },
    });
    const doc = (sheets) => ({ styleSheets: sheets, baseURI: 'http://host/page' });

    const families = new Set(['fontawesome', 'chemstrap-icons']);

    it('inlines the used icon fonts as data URLs', async () => {
      const sheets = [
        { get cssRules() { throw new Error('cross-origin'); } },
        { href: 'http://host/assets/app.css', cssRules: [
          fontRule('Roboto', 'url(r.woff2) format("woff2")'),
          fontRule('FontAwesome', 'url("fa.woff2?v=4") format("woff2")'),
        ] },
      ];
      const fetchFn = sinon.stub().resolves({ ok: true, arrayBuffer: async () => new TextEncoder().encode('abc').buffer });
      const css = await iconFontEmbedCSS(families, doc(sheets), fetchFn);
      expect(fetchFn.calledOnceWith('http://host/assets/fa.woff2?v=4')).toBe(true);
      expect(css).toMatch(/font-family: FontAwesome/);
      expect(css).toMatch(/url\(data:font\/woff2;base64,YWJj\)/);
    });

    it('returns an empty string when the font is missing or cannot be fetched', async () => {
      expect(await iconFontEmbedCSS(families, doc([]), sinon.stub())).toEqual('');
      const sheets = [{ href: null, cssRules: [fontRule('FontAwesome', 'url(fa.woff2) format("woff2")')] }];
      expect(await iconFontEmbedCSS(families, doc(sheets), sinon.stub().resolves({ ok: false }))).toEqual('');
      expect(await iconFontEmbedCSS(families, doc(sheets), sinon.stub().rejects(new Error('x')))).toEqual('');
    });
  });
});
