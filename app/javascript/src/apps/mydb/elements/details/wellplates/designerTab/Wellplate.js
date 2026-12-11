import React, { useState } from 'react';
import PropTypes from 'prop-types';
import WellContainer from 'src/apps/mydb/elements/details/wellplates/designerTab/WellContainer';
import WellDetails from 'src/apps/mydb/elements/details/wellplates/designerTab/WellDetails';
import WellplateModel from 'src/models/Wellplate';
import WellModel from 'src/models/Well';

const HorizontalHeaderField = ({ label }) => {
  return (<div className="fw-bold text-center wellplate-horizontal-header-field">{label}</div>);
}

const VerticalHeaderField = ({ label }) => {
  return (
    <div className="d-inline-flex align-items-center fw-bold text-right wellplate-vertical-header-field">{label}</div>
  );
}

const Wellplate = ({ wellplate, handleWellsChange, readOnly }) => {
  const [selectedWell, setSelectedWell] = useState(null)

  const swapWells = (firstWell, secondWell) => {
    if (readOnly) { return; }

    const wells = wellplate.wells
    const firstWellId = wells.indexOf(firstWell);
    const secondWellId = wells.indexOf(secondWell);
    const sample = wells[firstWellId].sample;
    wells[firstWellId].sample = wells[secondWellId].sample;
    wells[secondWellId].sample = sample;
    handleWellsChange(wells);
  }

  const dropSample = (droppedSample, well) => {
    if (readOnly) { return; }

    const wells = wellplate.wells
    const wellId = wells.indexOf(well);
    const sample = droppedSample.buildChild();
    wells[wellId] = {
      ...well,
      sample
    };
    handleWellsChange(wells);
  }

  const hideDetails = () => {
    setSelectedWell(null);
  }

  const isWellActive = (well) => {
    if (selectedWell == null) return false

    return selectedWell.id === well.id;
  }

  const updateSelectedWell = (updatedWell) => {
    if (readOnly) { return; }

    const wells = wellplate.wells
    const wellIndex = wells.findIndex(well => well.id == updatedWell.id)
    if (wellIndex == -1) return;

    wells[wellIndex] = updatedWell
    handleWellsChange(wells);
  }

  const wellplateRows = (wellplate) => {
    const rows = []
    // generate first row - empty leading cell + column labels
    const columnLabels = []
    for (let columnIndex = 0; columnIndex <= wellplate.width; columnIndex += 1) {
      let label = WellplateModel.columnLabel(columnIndex);
      columnLabels.push(<HorizontalHeaderField key={`${label}-header`} label={label} />)
    }
    rows.push(columnLabels)

    // generate remaining rows with leading header field
    for (let rowIndex = 1; rowIndex <= wellplate.height; rowIndex += 1) {
      const row = [<VerticalHeaderField key={`${rowIndex}-vertical-header`} label={WellplateModel.rowLabel(rowIndex)} />]
      rows.push(row)
    }

    // fill rows with well cells
    wellplate.wells.forEach(well => {
      // a well without a position, or outside the plate, has no cell to show
      if (!WellModel.isPlaceable(well.position) || !rows[well.position.y]) return;

      rows[well.position.y][well.position.x] = (
        <div key={`well_${well.id}`} onClick={event => setSelectedWell(well)}>
          <WellContainer
            well={well}
            swapWells={swapWells}
            dropSample={dropSample}
            active={isWellActive(well)}
            readOnly={readOnly}
            key={`${well.id}-container`}
          />
        </div>
      )
    })

    // fill
    return rows;
  }

  return (
    <div className="d-inline-flex flex-column">
      {wellplateRows(wellplate).map(rowContent => (
        <div className="d-inline-flex flex-row" key={`${wellplate.id}-row-content-${Math.random()}`}>{rowContent}</div>
      ))}
      {selectedWell &&
        <WellDetails
          well={selectedWell}
          readoutTitles={wellplate.readout_titles}
          handleClose={hideDetails}
          onChange={updateSelectedWell}
          readOnly={readOnly}
        />
      }
    </div>
  )
}

Wellplate.propTypes = {
  wellplate: PropTypes.instanceOf(WellplateModel),
  handleWellsChange: PropTypes.func.isRequired,
  readOnly: PropTypes.bool,
};

Wellplate.defaultProps = {
  readOnly: false,
};

export default Wellplate;
