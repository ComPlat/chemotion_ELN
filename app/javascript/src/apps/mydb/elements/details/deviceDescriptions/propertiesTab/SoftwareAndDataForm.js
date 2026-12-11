import React, { useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Col, Form, Row, Table } from 'react-bootstrap';
import { useDrag, useDrop } from 'react-dnd';
import { v4 as uuid } from 'uuid';
import DatePicker from 'react-datepicker';
import moment from 'moment';
import { Select } from 'src/components/common/Select';
import {
  dateTimePickerInput, multiSelectInput, selectInput, textInput,
} from 'src/apps/mydb/elements/details/deviceDescriptions/FormFields';
import { deviceDescriptionSelectOptions } from 'src/apps/mydb/elements/details/deviceDescriptions/SelectOptions';

const softwareColumns = [
  { field: 'name', label: 'Name', type: 'text' },
  { field: 'version', label: 'Version', type: 'text' },
  { field: 'installed', label: 'Installed', type: 'date' },
  { field: 'deactivated', label: 'Deactivated', type: 'date' },
  { field: 'comment', label: 'Comment', type: 'text' },
];

// Keep UI identities outside the saved row data; removed rows can be garbage-collected.
const rowKeys = new WeakMap();
const getRowKey = (row) => {
  if (!rowKeys.has(row)) rowKeys.set(row, uuid());
  return rowKeys.get(row);
};

const SoftwareRow = ({ row, index, changeRow, removeRow, moveRow, readonly }) => {
  const [, drag] = useDrag({
    type: 'device-software-row',
    item: { index },
    canDrag: !readonly,
  });
  const [{ isOver }, drop] = useDrop({
    accept: 'device-software-row',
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
            aria-label={`Move software entry ${index + 1}`}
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
            aria-label={`Remove software entry ${index + 1}`}
            onClick={() => removeRow(index)}
          >
            <i className="fa fa-minus" aria-hidden="true" />
          </Button>
        </div>
      </td>
      <td>
        <Select
          aria-label={`Software role ${index + 1}`}
          options={deviceDescriptionSelectOptions.software_role}
          value={deviceDescriptionSelectOptions.software_role.find((option) => option.value === row.role) || null}
          isClearable
          isDisabled={readonly}
          onChange={(option) => changeRow(index, 'role', option ? option.value : '')}
        />
      </td>
      {softwareColumns.map(({ field, label, type }) => {
        const selectedDate = type === 'date' && row[field] ? moment(row[field], 'YYYY-MM-DD', true) : null;
        return (
          <td key={field}>
            {type === 'date' ? (
              <DatePicker
                customInput={<Form.Control aria-label={`Software ${label.toLowerCase()} ${index + 1}`} />}
                selected={selectedDate?.isValid() ? selectedDate.toDate() : null}
                dateFormat="dd/MM/yyyy"
                placeholderText="dd/mm/yyyy"
                strictParsing
                disabled={readonly}
                isClearable={!readonly}
                popperPlacement="bottom-end"
                wrapperClassName="w-100"
                onChange={(date) => changeRow(index, field, date ? moment(date).format('YYYY-MM-DD') : '')}
              />
            ) : (
              <Form.Control
                aria-label={`Software ${label.toLowerCase()} ${index + 1}`}
                type={type}
                disabled={readonly}
                value={row[field] || ''}
                onChange={(event) => changeRow(index, field, event.target.value)}
              />
            )}
          </td>
        );
      })}
    </tr>
  );
};

SoftwareRow.propTypes = {
  row: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  changeRow: PropTypes.func.isRequired,
  removeRow: PropTypes.func.isRequired,
  moveRow: PropTypes.func.isRequired,
  readonly: PropTypes.bool.isRequired,
};

const SoftwareAndDataForm = ({ deviceDescription, store, readonly = false }) => {
  const [recordingTime, setRecordingTime] = useState(false);
  const software = deviceDescription.software || [];
  const changeSoftware = (rows) => {
    if (!readonly) store.changeDeviceDescription('software', rows);
  };
  const changeRow = (index, field, value) => changeSoftware(
    software.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      const updatedRow = { ...row, [field]: value };
      // Editing replaces the row object, but its controls must keep their identity.
      rowKeys.set(updatedRow, getRowKey(row));
      return updatedRow;
    })
  );
  const removeRow = (index) => changeSoftware(software.filter((row, rowIndex) => rowIndex !== index));
  const moveRow = (from, to) => {
    if (from === to || to < 0 || to >= software.length) return;
    const reordered = [...software];
    const [row] = reordered.splice(from, 1);
    reordered.splice(to, 0, row);
    changeSoftware(reordered);
  };

  return (
    <>
      <Form.Label>Software</Form.Label>
      <Table responsive className="mb-3 align-middle">
        <thead>
          <tr>
            <th scope="col">
              <Button
                size="sm"
                disabled={readonly}
                aria-label="Add software entry"
                title="Add an entry"
                onClick={() => changeSoftware([...software, {
                  role: '', name: '', version: '', installed: null, deactivated: null, comment: '',
                }])}
              >
                <i className="fa fa-plus" aria-hidden="true" />
              </Button>
            </th>
            <th scope="col">Role</th>
            {softwareColumns.map(({ field, label }) => <th scope="col" key={field}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {software.length === 0 && <tr><td colSpan={7} className="text-center">(No data)</td></tr>}
          {software.map((row, index) => (
            <SoftwareRow
              key={getRowKey(row)}
              row={row}
              index={index}
              changeRow={changeRow}
              removeRow={removeRow}
              moveRow={moveRow}
              readonly={readonly}
            />
          ))}
        </tbody>
      </Table>
      <Row className="mb-3">
        <Col md={4}>
          {selectInput(
            deviceDescription, store, 'remote_service_access', 'Remote service access',
            deviceDescriptionSelectOptions.yes_or_no, 'e.g. Thermo Fisher RAPID', readonly
          )}
        </Col>
      </Row>
      <Row className="mb-3">
        <Col>
          {multiSelectInput(
            deviceDescription, store, 'data_formats', 'Data formats', deviceDescriptionSelectOptions.data_formats,
            undefined, readonly
          )}
        </Col>
      </Row>
      <Row className="mb-3">
        <Col md={6}>
          {textInput(deviceDescription, store, 'data_storage_location', 'Data storage location', undefined, readonly)}
        </Col>
        <Col md={6}>
          {recordingTime || deviceDescription.data_storage_valid_from
            ? dateTimePickerInput(
              deviceDescription, store, 'data_storage_valid_from', 'Valid from', undefined, readonly
            )
            : (
              <Form.Group>
                <Form.Label>Valid from</Form.Label>
                <div>
                  <Button
                    variant="light"
                    size="sm"
                    disabled={readonly}
                    aria-label="Record time"
                    title="Record time"
                    onClick={() => setRecordingTime(true)}
                  >
                    <i className="fa fa-clock-o" aria-hidden="true" />
                  </Button>
                </div>
              </Form.Group>
            )}
        </Col>
      </Row>
      <Row className="mb-3">
        <Col>
          {textInput(deviceDescription, store, 'data_storage_comment', 'Data storage comment', undefined, readonly)}
        </Col>
      </Row>
      <Row className="mb-3">
        <Col>
          {textInput(deviceDescription, store, 'instrument_web_page', 'Instrument web page', undefined, readonly)}
        </Col>
      </Row>
    </>
  );
};

SoftwareAndDataForm.propTypes = {
  deviceDescription: PropTypes.object.isRequired,
  store: PropTypes.object.isRequired,
  readonly: PropTypes.bool,
};

export default SoftwareAndDataForm;
