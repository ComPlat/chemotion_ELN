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

export const downloadDataUrl = (dataUrl, fileName) => {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const defaultDeps = { toPng, toSvg, jsPDF, download: downloadDataUrl };

export const exportGraph = async (viewportElement, nodes, format, fileName, deps = {}) => {
  const { toPng: png, toSvg: svg, jsPDF: Pdf, download } = { ...defaultDeps, ...deps };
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
  });
  pdf.addImage(dataUrl, 'PNG', 0, 0, width, height);
  pdf.save(fileName);
};
