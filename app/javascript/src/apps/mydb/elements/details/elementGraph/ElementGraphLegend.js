import React from 'react';

import { NODE_STYLE, EDGE_STYLE } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';

const titleize = (key) => key.replace(/_/g, ' ');

const ElementGraphLegend = () => {
  const edgeLabels = [...new Set(Object.values(EDGE_STYLE).map(({ label }) => label))];

  return (
    <div className="element-graph-legend d-flex flex-wrap gap-3 small mt-2">
      {Object.entries(NODE_STYLE).map(([type, { color, icon }]) => (
        <span key={type} className="d-inline-flex align-items-center gap-1">
          <i className={icon} style={{ color }} />
          {titleize(type)}
        </span>
      ))}
      <span className="text-muted">
        Relations:
        {' '}
        {edgeLabels.join(', ')}
        {' '}
        (dashed = indirect or reference)
      </span>
    </div>
  );
};

export default ElementGraphLegend;
