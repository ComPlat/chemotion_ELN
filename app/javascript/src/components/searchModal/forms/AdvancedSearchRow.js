/* eslint-disable react/prop-types */
import React, { useContext } from 'react';
import { Form } from 'react-bootstrap';
import { Select } from 'src/components/common/Select';
import TreeSelect from 'antd/lib/tree-select';
import { StoreContext } from 'src/stores/mobx/RootStore';

import SelectFieldData from 'src/components/searchModal/forms/SelectFieldData';
import { mapperFields, unitMapperFields } from 'src/components/searchModal/forms/SelectMapperData';
import { statusOptions, temperatureOptions, durationOptions } from 'src/components/staticDropdownOptions/options';
import { selectOptions } from 'src/apps/mydb/elements/details/sequenceBasedMacromoleculeSamples/SelectOptions';
import { deviceDescriptionSelectOptions } from 'src/apps/mydb/elements/details/deviceDescriptions/SelectOptions';

// Not in SelectFieldData: the detail search keys its inputs by column and would mix it up with the sample name
const moleculeNameField = {
  value: { column: 'name', label: 'Molecule name', type: 'text', table: 'molecule_names' },
  label: 'Molecule name',
};

// Fields compared as numbers with a unit; they use their own matchers and can not be matched with free text
const specialMatcherFields = ['temperature', 'duration', 'sequence_length'];

// Searches the value in all other fields of the dropdown at once (see ConditionsForAdvancedSearch)
const searchAllField = (fieldOptions) => ({
  value: {
    column: 'search_all',
    label: 'Search all',
    type: 'text',
    fields: fieldOptions
      .map(({ value }) => value)
      .filter(({ column }) => !specialMatcherFields.includes(column)),
  },
  label: 'Search all',
});

const AdvancedSearchRow = ({ idx }) => {
  const { searchStore, userStore } = useContext(StoreContext);
  const selection = searchStore.advancedSearchValues[idx];
  const { searchElement } = searchStore;
  let mapperOptions = mapperFields;
  let fieldOptions = [];

  if (['sequence_based_macromolecule_samples', 'device_descriptions', 'cell_lines'].includes(searchElement.table)) {
    fieldOptions = SelectFieldData[searchElement.table];
  } else {
    fieldOptions = SelectFieldData.fields[searchElement.table];
  }

  fieldOptions = fieldOptions?.filter(f => {
    return f.value.advanced === true && f.value.advanced !== undefined
  });
  if (searchElement.table === 'samples') { fieldOptions = [...fieldOptions, moleculeNameField]; }
  const selectFieldOptions = fieldOptions?.length > 1 ? [searchAllField(fieldOptions), ...fieldOptions] : fieldOptions;

  if (specialMatcherFields.includes(selection.field.column)) {
    mapperOptions = unitMapperFields;
  }

  const linkSelectSpacer = selection.link === '' ? '' : 'visible';
  const selectedFieldOption = selection.field.label === 'Name' && ['samples', 'cell_lines']
    .includes(searchElement.table)
    ? fieldOptions[0].value
    : selection.field;

  const logicalOperators = [
    { value: 'AND', label: 'AND' },
    { value: 'OR', label: 'OR' }
  ];

  const { rxnos } = userStore;
  const functionOrApplicationOptions = selectOptions['sample_function_or_application'];
  const generalTagsOptions = deviceDescriptionSelectOptions['device_tags'];

  const formElementValue = (formElement, e) => {
    switch (formElement) {
      case 'value':
        return typeof e.target !== 'undefined'
          ? e.target.value
          : (typeof e.value !== 'undefined' ? e.value : e);
      case 'field':
      case 'link':
      case 'match':
      case 'unit':
        return e.value;
      default:
        return e;
    }
  };

  const temperatureConditions = (searchValues, column) => {
    if (searchValues['unit'] === '' || column === 'temperature') {
      searchValues['unit'] = '°C';
    }
    if (searchValues['match'] !== '=') {
      searchValues['match'] = '=';
    }
    return searchValues;
  };

  const durationConditions = (searchValues, column) => {
    if (searchValues['unit'] === '' || column === 'duration') {
      searchValues['unit'] = 'Hour(s)';
    }
    if (searchValues['match'] !== '=') {
      searchValues['match'] = '=';
    }
    return searchValues;
  };

  const checkValueForNumber = (value) => {
    if (isNaN(Number(value))) {
      searchStore.addErrorMessage('Only numbers are allowed');
    }
  };

  const onChange = (formElement) => (e) => {
    let searchValues = { ...searchStore.advancedSearchValues[idx] };
    searchStore.removeErrorMessage();

    if (e === undefined) {
      searchValues[formElement] = '';
      searchStore.addAdvancedSearchValue(idx, searchValues);
      return;
    }

    const value = formElementValue(formElement, e, e.currentTarget);
    searchValues[formElement] = value;
    searchValues['table'] = searchElement.table;
    searchValues['element_id'] = searchElement.element_id;

    const fieldColumn = searchValues.field.column;

    if (searchElement.table === 'cell_lines' && selection.field.label === 'Name' && !searchValues.field.table) {
      const searchValuesField = { ...searchValues.field };
      searchValuesField.table = selectedFieldOption.table;
      searchValues.field = searchValuesField;
    }
    if (value.column === 'temperature') { searchValues = temperatureConditions(searchValues, value.column); }
    if (value.column === 'duration') { searchValues = durationConditions(searchValues, value.column); }
    if (specialMatcherFields.includes(searchValues.field.column)) { checkValueForNumber(searchValues.value); }

    const fieldNotSpecial = !specialMatcherFields.includes(fieldColumn);
    const valueNotSpecial = !specialMatcherFields.includes(value.column);
    if (fieldNotSpecial && formElement !== 'unit' && valueNotSpecial) {
      searchValues['unit'] = '';
    }
    if (fieldNotSpecial && ['>', '<'].includes(searchValues['match']) && formElement !== 'match') {
      searchValues['match'] = '=';
    }
    if (value.opt === 'rows' && searchValues['match'] !== 'ILIKE') { searchValues['match'] = 'ILIKE'; }
    searchStore.addAdvancedSearchValue(idx, searchValues);
  };

  const filterTreeNode = (input, child) => String(
    child.props.search && child.props.search.toLowerCase()
  ).indexOf(input && input.toLowerCase()) !== -1;

  const defaultValueField = (
    <Form.Control
      type="text"
      value={selection.value}
      className="value-select"
      placeholder="Search value"
      onChange={onChange('value')}
    />
  );

  const valueField = () => {
    if (selection.field === '') { return defaultValueField; }

    switch (selection.field.column) {
      case 'status':
        return (
          <div className="value-field-select">
            <Select
              options={statusOptions}
              placeholder="Select status"
              value={statusOptions.filter(({ value }) => value === selection.value)}
              isClearable={false}
              onChange={onChange('value')}
            />
          </div>
        );
      case 'rxno':
        return (
          <div className="value-field-select">
            <TreeSelect
              value={selection.value}
              showSearch={true}
              treeData={rxnos}
              allowClear
              placeholder="Select type"
              dropdownStyle={{ maxHeight: '250px', zIndex: '500000' }}
              onChange={onChange('value')}
              filterTreeNode={filterTreeNode}
            />
          </div>
        );
      case 'temperature':
        return (
          <>
            <div className="value-field-select">
              <Select
                options={temperatureOptions}
                placeholder="Select unit"
                value={temperatureOptions.filter(({ value }) => value === selection.unit)}
                isClearable={false}
                onChange={onChange('unit')}
              />
            </div>
            <div className="value-field-select">
              <Form.Control
                type="text"
                value={selection.value}
                as="textarea"
                rows={1}
                className="value-select-unit"
                placeholder="Search value"
                onChange={onChange('value')}
              />
            </div>
          </>
        );
      case 'duration':
        return (
          <>
            <div className="value-field-select">
              <Select
                options={durationOptions}
                placeholder="Select unit"
                value={durationOptions.filter(({ value }) => value === selection.unit)}
                isClearable={false}
                onChange={onChange('unit')}
              />
            </div>
            <div className="value-field-select">
              <Form.Control
                type="text"
                value={selection.value}
                as="textarea"
                rows={1}
                className="value-select-unit"
                placeholder="Search value"
                onChange={onChange('value')}
              />
            </div>
          </>
        );
      case 'function_or_application':
        return (
          <div className="value-field-select">
            <Select
              options={functionOrApplicationOptions}
              placeholder="Select function or application"
              value={functionOrApplicationOptions.filter(({ value }) => value === selection.value)}
              isClearable={false}
              onChange={onChange('value')}
            />
          </div>
        );
      case 'general_tags':
        return (
          <div className="value-field-select">
            <Select
              options={generalTagsOptions}
              placeholder="Select tags"
              value={generalTagsOptions.filter(({ value }) => value === selection.value)}
              isClearable={false}
              onChange={onChange('value')}
            />
          </div>
        );
      default:
        return defaultValueField;
    }
  };

  return (
    <div className="advanced-search-row">
      <div className="link-select">
        <div className={`link-select-spacer ${linkSelectSpacer}`}>
          <Select
            options={logicalOperators}
            value={logicalOperators.filter(({ value }) => value === selection.link)}
            isClearable={false}
            onChange={onChange('link')}
          />
        </div>
      </div>
      <div className="match-select">
        <Select
          options={mapperOptions}
          placeholder="Select search mapper"
          value={mapperOptions.filter(({ value }) => value === selection.match)}
          isClearable={false}
          className="match-select-options"
          onChange={onChange('match')} />
      </div>
      <div className="field-select">
        <Select
          options={selectFieldOptions}
          isClearable={false}
          placeholder="Select search field"
          value={selectedFieldOption}
          className="field-select-options"
          onChange={onChange('field')} />
      </div>
      {valueField()}
    </div>
  );
};

export default AdvancedSearchRow;
