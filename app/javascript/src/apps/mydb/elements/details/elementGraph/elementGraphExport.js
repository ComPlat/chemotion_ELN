import { getNodesBounds, getViewportForBounds } from 'reactflow';
import { toPng, toSvg } from 'html-to-image';
import { jsPDF } from 'jspdf';

const MAX_SIZE = 4000;
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 2;
const BACKGROUND = '#ffffff';
const MIME = { png: 'image/png', svg: 'image/svg+xml', pdf: 'application/pdf' };

export const exportFileName = (rootLabel, ext) => {
  const label = String(rootLabel || '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return label ? `element-graph-${label}.${ext}` : `element-graph.${ext}`;
};

// Image size and viewport transform that fit all nodes, the long side capped at MAX_SIZE.
export const graphImageOptions = (nodes, { padding = 0.1 } = {}) => {
  const bounds = getNodesBounds(nodes);
  const rawWidth = Math.max(bounds.width, 1);
  const rawHeight = Math.max(bounds.height, 1);
  const factor = 1 + 2 * padding;
  const scale = Math.min(1, MAX_SIZE / (rawWidth * factor), MAX_SIZE / (rawHeight * factor));
  const width = Math.max(1, Math.round(rawWidth * factor * scale));
  const height = Math.max(1, Math.round(rawHeight * factor * scale));
  const { x, y, zoom } = getViewportForBounds(bounds, width, height, MIN_ZOOM, MAX_ZOOM, padding);
  return { width, height, transform: `translate(${x}px, ${y}px) scale(${zoom})` };
};

// Controls inside the nodes (re-centre button, connection handles) do not belong in the image.
export const exportFilter = (node) => {
  if (!node || !node.classList) return true;
  return !(node.tagName === 'BUTTON' || node.classList.contains('react-flow__handle'));
};

const FONT_FORMATS = [['woff2', 'font/woff2'], ['woff', 'font/woff'], ['truetype', 'font/ttf']];

const toBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

// Picks one web font file from an @font-face src list: woff2, else woff, else ttf.
export const pickFontUrl = (src) => {
  const pattern = /url\(\s*["']?([^"')]+)["']?\s*\)\s*format\(\s*["']?([\w-]+)["']?\s*\)/g;
  const entries = [...String(src || '').matchAll(pattern)]
    .map(([, url, format]) => ({ url, format }));
  const found = FONT_FORMATS
    .map(([format, mime]) => ({ mime, entry: entries.find((e) => e.format === format) }))
    .find(({ entry }) => entry);
  return found ? { url: found.entry.url, mime: found.mime } : null;
};

const normalizeFamily = (family) => String(family || '').trim().replace(/["']/g, '').toLowerCase();

// Font families of the icons (<i>, glyph in ::before) below root, e.g. chemstrap-icons, FontAwesome.
export const iconFontFamilies = (root) => {
  const families = new Set();
  if (!root || !root.querySelectorAll) return families;
  root.querySelectorAll('i').forEach((icon) => {
    [getComputedStyle(icon, '::before').fontFamily, getComputedStyle(icon).fontFamily].forEach((list) => {
      String(list || '').split(',').forEach((f) => { if (normalizeFamily(f)) families.add(normalizeFamily(f)); });
    });
  });
  return families;
};

// @font-face CSS with the given (icon) font families inlined as data URLs. html-to-image's own font
// embedding misses the icon fonts, so the node icons would render as empty boxes.
// Resolves to '' if none is found.
export const iconFontEmbedCSS = async (families, doc = document, fetchFn = (url) => fetch(url)) => {
  const rules = [];
  Array.from(doc.styleSheets || []).forEach((sheet) => {
    let sheetRules = [];
    try { sheetRules = Array.from(sheet.cssRules || []); } catch (e) { return; } // cross-origin sheet
    sheetRules
      .filter((r) => r.type === 5 && families.has(normalizeFamily(r.style.getPropertyValue('font-family'))))
      .forEach((r) => rules.push({ rule: r, base: sheet.href || doc.baseURI }));
  });
  const css = await Promise.all(rules.map(async ({ rule, base }) => {
    const font = pickFontUrl(rule.style.getPropertyValue('src'));
    if (!font) return '';
    try {
      const response = await fetchFn(new URL(font.url, base).href);
      if (!response.ok) return '';
      const base64 = toBase64(await response.arrayBuffer());
      const prop = (name, fallback) => rule.style.getPropertyValue(name) || fallback;
      return `@font-face { font-family: ${prop('font-family')}; font-weight: ${prop('font-weight', 'normal')}; `
        + `font-style: ${prop('font-style', 'normal')}; src: url(data:${font.mime};base64,${base64}); }`;
    } catch (e) {
      return '';
    }
  }));
  return css.filter(Boolean).join('\n');
};

export const downloadDataUrl = (dataUrl, fileName) => {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const defaultDeps = {
  toPng, toSvg, jsPDF, download: downloadDataUrl, fontEmbedCSS: iconFontEmbedCSS,
};

export const exportGraph = async (viewportElement, nodes, format, fileName, deps = {}) => {
  const {
    toPng: png, toSvg: svg, jsPDF: Pdf, download, fontEmbedCSS,
  } = { ...defaultDeps, ...deps };
  if (!MIME[format]) throw new Error(`Unsupported export format: ${format}`);
  if (!viewportElement) throw new Error('Graph viewport not found');

  const { width, height, transform } = graphImageOptions(nodes);
  const options = {
    backgroundColor: BACKGROUND,
    width,
    height,
    canvasWidth: width,
    canvasHeight: height,
    pixelRatio: 1,
    filter: exportFilter,
    // our own icon-font CSS; '' makes html-to-image skip its font lookup, which misses the icons
    fontEmbedCSS: await fontEmbedCSS(iconFontFamilies(viewportElement)),
    style: {
      width: `${width}px`, height: `${height}px`, transform, transformOrigin: '0 0',
    },
  };

  if (format === 'svg') {
    download(await svg(viewportElement, options), fileName);
    return;
  }
  const dataUrl = await png(viewportElement, options);
  if (format === 'png') {
    download(dataUrl, fileName);
    return;
  }
  const pdf = new Pdf({
    orientation: width >= height ? 'landscape' : 'portrait',
    unit: 'px',
    format: [width, height],
    compress: true,
  });
  // without compression jsPDF stores the decoded bitmap: ~30 MB for a 3000 px graph
  pdf.addImage(dataUrl, 'PNG', 0, 0, width, height, undefined, 'FAST');
  pdf.save(fileName);
};
