/* eslint-disable camelcase */
import React, { useState } from 'react';
import {
  Button,
  Form,
} from 'react-bootstrap';
import SVG from 'react-inlinesvg';
import PropTypes from 'prop-types';
import centerDrawing from 'src/apps/mydb/elements/details/wellplates/designerTab/centerDrawing';
import AppModal from 'src/components/common/AppModal';
import { Select } from 'src/components/common/Select';
import { wellplateShowSample } from 'src/utilities/routesUtils';
import Aviator from 'aviator';
import ColorLabel from 'src/components/common/ColorLabel';
import { colorOptions } from 'src/components/staticDropdownOptions/options';

const navigateToSample = (sample) => {
  const { params, uri } = Aviator.getCurrentRequest();
  Aviator.navigate(`${uri}/sample/${sample.id}`, { silent: true });
  wellplateShowSample({ params: { ...params, sampleID: sample.id } });
};

const sampleName = (sample) => {
  if (sample == null) return 'No Sample selected';

  const { name, external_label, short_label } = sample;
  const sampleNameLabel = `${name || ''} ${external_label || ''} ${short_label || ''}`;
  if (sample.isNew) {
    return sampleNameLabel;
  }
  return (
    <a onClick={() => navigateToSample(sample)} role="button" className="text-primary">
      {sampleNameLabel}
    </a>
  );
};

const sampleVisualisation = (well, onChange, readOnly) => {
  const { sample } = well;
  let svg = null;
  let removeButton = null;
  const removeSampleFromWell = () => {
    well.sample = null;
    onChange(well);
  };

  if (sample) {
    let svgElement = null;
    svg = (
      <SVG
        key={sample.id}
        className="molecule-mid w-100 h-100"
        src={sample.svgPath}
        innerRef={(element) => { svgElement = element; }}
        onLoad={() => centerDrawing(svgElement)}
      />
    );
    if (!readOnly) {
      removeButton = (
        <Button size="sm" variant="danger" onClick={removeSampleFromWell}>
          Clear well
        </Button>
      );
    }
  }
  return (
    <>
      {removeButton}
      <div className="well-details-svg-container d-flex align-items-center justify-content-center">
        {svg}
      </div>
      <p className="wellplate-overlay text-center">
        {sampleName(sample)}
        <br />
        {sample?.molecule?.iupac_name || ''}
      </p>
    </>
  );
};

const readoutSection = (readouts, readoutTitles) => {
  if (!readouts || readouts.every((readout) => readout.unit == '' && readout.value == '')) return null;

  const readoutListItems = readouts.map((readout, index) => (
    <li key={`readout_${index}`}>
      <strong>
        {readoutTitles[index]}
        :
      </strong>
      {readout.value}
    </li>
  ));

  return (
    <div className="mt-3">
      <h4>Readouts</h4>
      <ul>
        {readoutListItems}
      </ul>
    </div>
  );
};

const labelSelection = (well, onChange, readOnly) => {
  const wellLabels = well.label ? well.label.split(',') : [];
  const labelsIncludesMolecularStructure = wellLabels.some((item) => item === 'Molecular structure');
  const labelsIncludeNonMolecularStructure = wellLabels.some((item) => item !== 'Molecular structure');

  const labelOptions = [
    { label: 'Name', value: 'Name', disabled: labelsIncludesMolecularStructure },
    { label: 'External label', value: 'External label', disabled: labelsIncludesMolecularStructure },
    { label: 'Molecular structure', value: 'Molecular structure', disabled: labelsIncludeNonMolecularStructure }
  ];

  return (
    <div className="mt-3">
      <h4>Select label type</h4>
      <Select
        name="label"
        isMulti
        options={labelOptions}
        value={labelOptions.filter(({ value }) => wellLabels.includes(value))}
        isDisabled={readOnly}
        isOptionDisabled={(option) => option.disabled}
        styles={{
          option: (provided, state) => {
            const isDisabled = state.data.disabled;
            return {
              ...provided,
              color: isDisabled ? 'gray' : 'black',
            };
          }
        }}
        onChange={(selectedOptions) => {
          const newLabel = selectedOptions.map((option) => option.label).join(',');
          well.label = newLabel;
          onChange(well);
        }}
      />
    </div>
  );
};

const colorPicker = (well, onChange, activeColor, setActiveColor, readOnly) => (
  <Form.Group controlId="formColorSelectorDisplay" className="mt-3">
    <Form.Label as="h4">Select Color</Form.Label>
    <Select
      className="rounded-corners"
      name="colorPicker"
      isClearable
      isDisabled={readOnly}
      options={colorOptions}
      value={colorOptions.find(({ value }) => value === activeColor) || null}
      onChange={(option) => {
        const hex = option?.value || null;
        const newColor = activeColor === hex ? null : hex;
        setActiveColor(newColor);
        onChange({ ...well, color_code: newColor });
      }}
      getOptionLabel={(option) => (
        <ColorLabel color={option.value} label={option.label} />
      )}
      maxHeight="200px"
      placeholder="Choose a color..."
    />
  </Form.Group>
);

function WellDetails({
  well, readoutTitles, leadingZeros, handleClose, onChange, readOnly
}) {
  const [activeColor, setActiveColor] = useState(well.color_code || null);
  return (
    <AppModal
      title={`Well Details for Well ${well.positionLabel(leadingZeros)}`}
      show={Boolean(well)}
      onHide={handleClose}
      showFooter={false}
    >
      {sampleVisualisation(well, onChange, readOnly)}
      {labelSelection(well, onChange, readOnly)}
      {readoutSection(well.readouts, readoutTitles)}
      {colorPicker(well, onChange, activeColor, setActiveColor, readOnly)}
    </AppModal>
  );
}

WellDetails.propTypes = {
  well: PropTypes.object.isRequired,
  readoutTitles: PropTypes.array.isRequired,
  leadingZeros: PropTypes.bool.isRequired,
  handleClose: PropTypes.func.isRequired,
  onChange: PropTypes.func.isRequired,
  readOnly: PropTypes.bool,
};

WellDetails.defaultProps = {
  readOnly: false,
};

export default WellDetails;
