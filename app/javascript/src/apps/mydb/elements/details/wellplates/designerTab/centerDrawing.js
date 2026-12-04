export default function centerDrawing(svg) {
  const frame = svg?.viewBox?.baseVal;
  const toSvg = svg?.getScreenCTM()?.inverse();
  if (!frame?.width || !frame?.height || !toSvg) return;

  const corners = [...svg.querySelectorAll('path, text, line, polyline, polygon, circle, ellipse')]
    .map((part) => part.getBoundingClientRect())
    .filter((box) => box.width || box.height)
    .flatMap((box) => [
      new DOMPoint(box.left, box.top).matrixTransform(toSvg),
      new DOMPoint(box.right, box.bottom).matrixTransform(toSvg),
    ]);
  if (corners.length === 0) return;

  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const { width, height } = frame;
  svg.setAttribute('viewBox', `${centerX - width / 2} ${centerY - height / 2} ${width} ${height}`);
}
