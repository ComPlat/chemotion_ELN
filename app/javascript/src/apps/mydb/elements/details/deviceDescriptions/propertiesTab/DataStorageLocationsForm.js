import React from 'react';
import PropTypes from 'prop-types';
import { Button, Form, Table } from 'react-bootstrap';
import { useDrag, useDrop } from 'react-dnd';
import DatePicker from 'react-datepicker';
import { v4 as uuid } from 'uuid';

const rowKeys = new WeakMap();
const getRowKey = (row) => {
  if (!rowKeys.has(row)) rowKeys.set(row, uuid());
  return rowKeys.get(row);
};

const textColumns = [
  { field: 'location', label: 'Data storage location' },
  { field: 'link', label: 'Link to location' },
];

const StorageLocationRow = ({ row, index, readonly, changeRow, removeRow, moveRow }) => {
  const [, drag] = useDrag({
    type: 'device-data-storage-row',
    item: { index },
    canDrag: !readonly,
  });
  const [{ isOver }, drop] = useDrop({
    accept: 'device-data-storage-row',
    canDrop: () => !readonly,
    drop: (item) => moveRow(item.index, index),
    collect: (monitor) => ({ isOver: monitor.isOver() }),
  });

  return (
    <tr ref={(node) => drop(node)} className={isOver ? 'bg-gray-100' : ''}>
      <td>
        <div className="d-flex gap-1">
          <Button
            ref={(node) => drag(node)}
            variant="link"
            className="p-1"
            disabled={readonly}
            aria-label={`Move storage location ${index + 1}`}
            title="Drag to reorder; use arrow keys to move up or down"
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                moveRow(index, index + (event.key === 'ArrowUp' ? -1 : 1));
              }
            }}
          >
            <i className="fa fa-arrows" aria-hidden="true" />
          </Button>
          <Button
            variant="light"
            size="sm"
            disabled={readonly}
            aria-label={`Remove storage location ${index + 1}`}
            onClick={() => removeRow(index)}
          >
            <i className="fa fa-minus" aria-hidden="true" />
          </Button>
        </div>
      </td>
      {textColumns.map(({ field, label }) => (
        <td key={field}>
          <Form.Control
            aria-label={`${label} ${index + 1}`}
            value={row[field] || ''}
            disabled={readonly}
            onChange={(event) => changeRow(index, field, event.target.value)}
          />
        </td>
      ))}
      <td>
        <DatePicker
          customInput={<Form.Control aria-label={`Storage valid from ${index + 1}`} />}
          selected={row.valid_from ? new Date(row.valid_from) : null}
          disabled={readonly}
          isClearable={!readonly}
          showTimeSelect
          timeFormat="HH:mm"
          timeIntervals={15}
          timeCaption="Time"
          dateFormat="dd/MM/yyyy HH:mm"
          placeholderText="dd/MM/YYYY HH:mm"
          popperPlacement="bottom-end"
          wrapperClassName="w-100"
          onChange={(date) => changeRow(index, 'valid_from', date ? date.toISOString() : '')}
        />
      </td>
    </tr>
  );
};

StorageLocationRow.propTypes = {
  row: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  readonly: PropTypes.bool.isRequired,
  changeRow: PropTypes.func.isRequired,
  removeRow: PropTypes.func.isRequired,
  moveRow: PropTypes.func.isRequired,
};

const DataStorageLocationsForm = ({ deviceDescription, store, readonly = false }) => {
  const locations = deviceDescription.data_storage_locations || [];
  const changeLocations = (rows) => {
    if (!readonly) store.changeDeviceDescription('data_storage_locations', rows);
  };
  const changeRow = (index, field, value) => changeLocations(
    locations.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      const updatedRow = { ...row, [field]: value };
      rowKeys.set(updatedRow, getRowKey(row));
      return updatedRow;
    })
  );
  const removeRow = (index) => changeLocations(locations.filter((row, rowIndex) => rowIndex !== index));
  const moveRow = (from, to) => {
    if (from === to || to < 0 || to >= locations.length) return;
    const reordered = [...locations];
    const [row] = reordered.splice(from, 1);
    reordered.splice(to, 0, row);
    changeLocations(reordered);
  };

  return (
    <>
      <Form.Label>Data storage locations</Form.Label>
      <Table responsive className="mb-3 align-middle" aria-label="Data storage locations">
        <thead>
          <tr>
            <th scope="col" style={{ width: '1%' }}>
              <Button
                size="sm"
                disabled={readonly}
                aria-label="Add storage location"
                title="Add an entry"
                onClick={() => changeLocations([...locations, { location: '', link: '', valid_from: null }])}
              >
                <i className="fa fa-plus" aria-hidden="true" />
              </Button>
            </th>
            {textColumns.map(({ field, label }) => <th scope="col" key={field}>{label}</th>)}
            <th scope="col">Valid from</th>
          </tr>
        </thead>
        <tbody>
          {locations.length === 0 && <tr><td colSpan={4} className="text-center">(No data)</td></tr>}
          {locations.map((row, index) => (
            <StorageLocationRow
              key={getRowKey(row)}
              row={row}
              index={index}
              readonly={readonly}
              changeRow={changeRow}
              removeRow={removeRow}
              moveRow={moveRow}
            />
          ))}
        </tbody>
      </Table>
    </>
  );
};

DataStorageLocationsForm.propTypes = {
  deviceDescription: PropTypes.object.isRequired,
  store: PropTypes.object.isRequired,
  readonly: PropTypes.bool,
};

export default DataStorageLocationsForm;
