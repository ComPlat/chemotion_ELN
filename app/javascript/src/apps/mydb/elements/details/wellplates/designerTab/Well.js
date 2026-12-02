import React, { Component } from 'react';
import PropTypes from 'prop-types';
import SVG from 'react-inlinesvg';
import centerDrawing from 'src/apps/mydb/elements/details/wellplates/designerTab/centerDrawing';

export default class Well extends Component {
  constructor(props) {
    super(props);
    this.svgRef = React.createRef();
  }

  render() {
    const {
      sample, active, label, forPrint
    } = this.props;
    if (!sample) return null;

    const className = (active) ? "well-molecule molecule-selected" : "well-molecule";
    const svg = (
      <div>
        {forPrint ? (
          <img className="rounded-circle" src={sample.svgPath} alt={sample.name} width={40} height={40} />
        ) : (
          <SVG
            className={className}
            key={sample.id}
            src={sample.svgPath}
            innerRef={this.svgRef}
            onLoad={() => centerDrawing(this.svgRef.current)}
          />
        )}
      </div>
    );
    if (!label) return svg;

    const labels = label.split(',');
    if (labels.some(item => item === 'Molecular structure')) return svg;

    const displayLabel = labels.map((labelPart) => {
      if (labelPart === 'Name') return sample.name;
      if (labelPart === 'External label') return sample.external_label;
      return '';
    }).join(', ');

    return (
      <div
        className="text-center lh-1"
        style={{ fontSize: '0.8rem' }}
      >
        {displayLabel}
      </div>
    );
  }
}

Well.propTypes = {
  sample: PropTypes.object,
  active: PropTypes.bool,
  label: PropTypes.string,
  forPrint: PropTypes.bool,
};
