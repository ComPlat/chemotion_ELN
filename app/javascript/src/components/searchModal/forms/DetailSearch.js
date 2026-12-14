import React, { useContext } from 'react';
import { Button, Form, InputGroup, Tabs, Tab, OverlayTrigger, Tooltip } from 'react-bootstrap';
import DatePicker from 'react-datepicker';
import { Select } from 'src/components/common/Select';
import TreeSelect from 'antd/lib/tree-select';
import SelectFieldData from 'src/components/searchModal/forms/SelectFieldData';
import SampleInventoryFieldData from 'src/components/searchModal/forms/SampleInventoryFieldData';
import AnalysesFieldData from 'src/components/searchModal/forms/AnalysesFieldData';
import MeasurementFieldData from 'src/components/searchModal/forms/MeasurementFieldData';
import MaintenanceFieldData from 'src/components/searchModal/forms/MaintenanceFieldData';
import { unitSystems } from 'src/components/staticDropdownOptions/units';
import { selectOptions } from 'src/apps/mydb/elements/details/sequenceBasedMacromoleculeSamples/SelectOptions';
import { deviceDescriptionSelectOptions } from 'src/apps/mydb/elements/details/deviceDescriptions/SelectOptions';
import UIStore from 'src/stores/alt/stores/UIStore';
import { observer } from 'mobx-react';
import { StoreContext } from 'src/stores/mobx/RootStore';
import { ionic_liquids } from 'src/components/staticDropdownOptions/ionic_liquids';
import { convertTemperature } from 'src/utilities/UnitsConversion';
import * as FieldOptions from 'src/components/staticDropdownOptions/options';

const DetailSearch = () => {
  const { searchStore, userStore } = useContext(StoreContext);
  const selection = searchStore.searchElement;
  let fieldOptions = SelectFieldData.fields[selection.table];
  fieldOptions = ['sequence_based_macromolecule_samples', 'device_descriptions', 'cell_lines'].includes(selection.table)
    ? SelectFieldData[selection.table]
    : fieldOptions;
  const { rxnos, chmos, unitsSystem, segmentKlasses, genericEls, dsKlasses, profile } = userStore;
  const layoutTabs = profile.data[`layout_detail_${selection.table.slice(0, -1)}`];
  const { currentCollection } = UIStore.getState();
  const tabSegment = currentCollection?.tabs_segment;
  const tabs = tabSegment && tabSegment[selection.table.slice(0, -1)]
    ? tabSegment[selection.table.slice(0, -1)]
    : layoutTabs;
  const genericFields = [];
  const genericSelectOptions = [];
  const fieldsByTab = [];
  const datasetOptions = [];
  const datasetSelectOptions = [];
  const inventoryData = SampleInventoryFieldData.chemicals;
  const analysesData = AnalysesFieldData.containers;
  const measurementData = MeasurementFieldData.measurements;
  const maintenanceData = MaintenanceFieldData.maintenance;
  const validFieldTypes = [
    'text', 'select', 'checkbox', 'system-defined', 'textarea', 'input-group', 'formula-field', 'table'
  ];

  const defaultDetailSearchValues = [{
    link: 'AND',
    match: 'ILIKE',
    table: selection.table,
    element_id: selection.element_id,
    field: {
      column: '',
      label: '',
    },
    value: '',
    smiles: '',
    sub_values: [],
    unit: '',
    available_options: [],
    validationState: null
  }];

  // A klass template is stored as the designer API, a klass upload or the hub sent it: it can have no layers,
  // or a layer without fields.
  const addGenericFieldsByLayers = (layers, fields, segment) => {
    Object.entries(layers || {})
      .sort((a, b) => a[1].position - b[1].position)
      .map((value) => {
        const label = value[1].label || '';
        const values = (value[1].fields || []).filter((f) => validFieldTypes.includes(f.type));
        const mappedValues = [];
        if (values.length >= 1) {
          values.map((v) => {
            if (segment.id !== undefined && v.table === undefined) {
              Object.assign(v, { table: 'segments', element_id: segment.id });
            }
            if (v.key === undefined) {
              Object.assign(v, { key: value[1].key });
            }
            mappedValues.push(v);
          });
          fields.push({ label, value: mappedValues });
        }
      });
  };

  const addGenericDatasetFieldsByLayers = (layers, fields, dataset) => {
    Object.entries(layers || {})
      .sort((a, b) => a[1].position - b[1].position)
      .map((value) => {
        const label = value[1].label || '';
        const values = (value[1].fields || []).filter((f) => validFieldTypes.includes(f.type));
        const mappedValues = [];
        if (values.length >= 1) {
          values.map((v) => {
            if (v.key === undefined) {
              Object.assign(v, { key: value[1].key });
            }
            if (v.table === undefined) {
              Object.assign(v, { table: 'datasets', column: `datasets_${v.field}`, term_id: dataset.ols_term_id });
            }
            mappedValues.push(v);
          });

          const valueExists = fields.filter((f) =>
            (f.value.length === mappedValues.length && f.label === label && f.term_id === dataset.ols_term_id)
          );

          if (valueExists.length < 1) {
            fields.push(
              {
                label, value: mappedValues, term_id: dataset.ols_term_id,
                cond_fields: [{ field: 'datasets_type', value: dataset.ols_term_id }],
              }
            );
          }
        }
      });
  };

  const pushSegmentToSegmentField = (segment) => {
    const { layers } = segment.properties_template;
    const options = segment.properties_template.select_options;
    if (options) {
      Object.assign(genericSelectOptions, options);
    }
    if (layers) {
      const segments = [];
      addGenericFieldsByLayers(layers, segments, segment);
      fieldsByTab.push({ label: segment.label, value: segments });
    }
  };

  const pushDatasetsToAnalysesFields = () => {
    if (!dsKlasses) { return; }

    const analysesTab = fieldsByTab.find((tab) => tab.label === 'Analyses');
    const headlineExists = analysesTab.value.filter((t) => t.value.type === 'headline');

    if (headlineExists.length < 1) {
      analysesTab.value.push(
        {
          value: {
            type: 'headline',
            label: 'Dataset metadata',
          },
          label: 'Dataset metadata',
        },
        {
          label: 'Datasets',
          value: {
            column: 'datasets_type',
            label: 'Dataset type',
            type: 'select',
            option_layers: 'datasets',
            table: 'datasets',
          },
        }
      );
    }

    dsKlasses.forEach((dataset) => {
      addGenericDatasetFieldsByLayers(dataset.properties_template.layers, analysesTab.value, dataset);
    });
  };

  if (dsKlasses) {
    dsKlasses.forEach((dataset) => {
      datasetOptions.push({ key: dataset.ols_term_id, label: dataset.label, value: dataset.ols_term_id });
      if (dataset.properties_template.select_options) {
        Object.entries(dataset.properties_template.select_options).map((options) => {
          datasetSelectOptions[`${options[0]}_${dataset.ols_term_id.replace(':', '_')}`] = options[1];
        });
      }
    });
    Object.assign(
      genericSelectOptions,
      {
        datasets: { options: datasetOptions },
        dataset_select: { options: datasetSelectOptions }
      }
    );
  }

  if (genericEls) {
    const currentGenericElement = genericEls.find((e) => e.name === selection.element_table.slice(0, -1));
    if (currentGenericElement) {
      const { layers } = currentGenericElement.properties_template;
      const options = currentGenericElement.properties_template.select_options;
      if (options) {
        Object.assign(genericSelectOptions, options);
      }

      fieldOptions.map((o) => { genericFields.push(o); });
      addGenericFieldsByLayers(layers, genericFields, {});
      fieldsByTab.push({ label: 'Properties', value: genericFields });
      fieldsByTab.push(...analysesData);
    }
  }

  if (tabs) {
    Object.entries(tabs)
      .filter((value) => value[1] > 0)
      .sort((a, b) => a[1] - b[1])
      .map((value) => {
        if (['properties', 'research_plan'].includes(value[0])) {
          fieldsByTab.push({ label: 'Properties', value: fieldOptions });
        }
        if (value[0] === 'analyses') {
          fieldsByTab.push(...analysesData);
          pushDatasetsToAnalysesFields();
        }
        if (value[0] === 'inventory') {
          fieldsByTab.push(...inventoryData);
        }
        if (value[0] === 'measurements') {
          fieldsByTab.push(...measurementData);
        }
        if (value[0] === 'maintenance') {
          fieldsByTab.push(...maintenanceData);
        }
        if (segmentKlasses) {
          segmentKlasses.filter((s) => {
            if (s.element_klass.name === selection.table.slice(0, -1) && s.label === value[0]) {
              pushSegmentToSegmentField(s);
            }
          });
        }
      });
  }

  const checkValueForNumber = (label, value) => {
    let validationState = null;
    const message = `${label}: Only numbers are allowed`;
    searchStore.removeErrorMessage(message);

    const regex = /^[0-9\s-]+$/;
    const numericCheck = label.includes('point') ? !regex.test(value) : isNaN(Number(value));

    if (numericCheck && value !== '') {
      searchStore.addErrorMessage(message);
      validationState = 'error';
    }

    return validationState;
  };

  const searchValueByStoreOrDefaultValue = (column) => {
    const index = searchStore.detailSearchValues.findIndex((f) => Object.keys(f).indexOf(column) !== -1);
    return (index !== -1 ? { ...searchStore.detailSearchValues[index][column] } : defaultDetailSearchValues[0]);
  };

  const subValuesForSearchValue = (searchValue, subValue, value) => {
    const subValues = searchValue.sub_values;
    if (Object.keys(subValue).length === 0) { return subValues; }

    if (subValues.length === 0) {
      subValues.push({ [subValue.id]: subValue.value });
    } else {
      subValues[0][subValue.id] = subValue.value;
    }

    if (subValues[0][subValue.id] === '' && value === '') {
      delete subValues[0][subValue.id];
    }

    return subValues;
  };

  const availableOptionsForTemperature = (searchValue, startValue, startUnit) => {
    const parsedStartValue = startValue.match(/^-?\d+(\.\d+)?$/g);

    if (parsedStartValue === null || isNaN(Number(parsedStartValue))) { return searchValue; }

    searchValue.available_options = [];
    searchValue.available_options.push({ value: parsedStartValue[0], unit: startUnit });

    let [convertedValue, convertedUnit] = convertTemperature(parsedStartValue[0], startUnit);
    searchValue.available_options.push({ value: convertedValue.trim(), unit: convertedUnit });

    [convertedValue, convertedUnit] = convertTemperature(convertedValue, convertedUnit);
    searchValue.available_options.push({ value: convertedValue.trim(), unit: convertedUnit });
    return searchValue;
  };

  const optionsForSelect = (option) => {
    let options = [];
    let genericOptions = [];
    let optionKey = '';
    let datasetOptionsByKey = [];

    if (option.field !== undefined) {
      genericOptions = genericFields.length >= 1 ? genericFields : fieldsByTab;
    }
    if (option.term_id && genericSelectOptions['dataset_select']) {
      optionKey = `${option.option_layers}_${option.term_id.replace(':', '_')}`;
      datasetOptionsByKey = genericSelectOptions['dataset_select'].options[optionKey];
    }

    if (option.type === 'system-defined') {
      const systemFields = Array.isArray(unitsSystem?.fields) ? unitsSystem.fields : [];
      const systemOptions = systemFields.find((u) => u.field === option.option_layers);

      if (option.column && option.column === 'duration') {
        options = FieldOptions.durationOptions;
      } else if (option.column && option.column === 'target_amount_value') {
        options = FieldOptions.amountSearchOptions;
      } else if (['sequence_based_macromolecule_samples', 'cellline_samples'].includes(option.table)) {
        options = unitSystems[option.option_layers];
      } else {
        options = systemOptions && Array.isArray(systemOptions.units) ? systemOptions.units : [];
      }
    } else if (option.term_id && optionKey && datasetOptionsByKey) {
      Object.values(datasetOptionsByKey.options).forEach((selectOption) => {
        selectOption.value = selectOption.value ? selectOption.value : selectOption.label;
        options.push(selectOption);
      });
    } else if ((genericOptions.length >= 1 || option.column === 'datasets_type')
      && genericSelectOptions[option.option_layers]) {
      Object.values(genericSelectOptions[option.option_layers].options).forEach((selectOption) => {
        selectOption.value = selectOption.value ? selectOption.value : selectOption.label;
        options.push(selectOption);
      });
    } else if (option.table === 'sequence_based_macromolecule_samples') {
      options = selectOptions[option.option_layers];
    } else if (option.table === 'device_descriptions') {
      options = deviceDescriptionSelectOptions[option.option_layers];
    } else {
      // eslint-disable-next-line import/namespace
      options = FieldOptions[option.option_layers];
    }
    if (options && options[0] && options[0].value !== '' && option.type !== 'system-defined') {
      options.unshift({ label: '', value: '' });
    }
    return options;
  };

  const valueByType = (type, e) => {
    switch (type) {
      case 'text':
      case 'textarea':
      case 'textWithAddOn':
      case 'textWithAddOnSelect':
      case 'system-defined':
      case 'formula-field':
      case 'subGroupWithAddOn':
        return e.target.value;
      case 'checkbox':
        return e.target.checked;
      case 'select':
        return e.value ? e.value : e.label;
      case 'solventSelect':
        return e.label;
      default:
        return e;
    }
  };

  const matchByField = (field, type) => {
    switch (field) {
      case 'boiling_point':
      case 'melting_point':
        return '<@';
      case 'ec_numbers':
        return '@>';
      case 'density':
      case 'molarity_value':
      case 'target_amount_value':
      case 'temperature':
      case 'duration':
      case 'purity':
      case 'value_measurement':
      case 'solvent_ratio':
      case 'molecular_mass':
      case 'concentration_value':
      case 'activity_per_volume_value':
      case 'activity_per_mass_value':
      case 'acetylation_lysin_number':
      case 'sequence_length':
      case 'molecular_weight':
      case 'version_installation_start_date':
      case 'version_installation_end_date':
      case 'planned_maintenance_date':
      case 'planned_maintenance_time':
      case 'unexpected_maintenance_date':
      case 'unexpected_maintenance_time':
      case 'optimal_growth_temp':
      case 'amount':
      case 'passage':
        return searchStore.numeric_match;
      case 'unit_measurement':
      case 'solvent_smiles':
        return '=';
      default:
        return type === 'system-defined' ? searchStore.numeric_match : (type === 'select' ? '=' : 'ILIKE');
    }
  };

  const setSearchStoreValues = (value, option, column, type, subValue, smiles) => {
    let searchValue = searchValueByStoreOrDefaultValue(column);
    const dateFields = ['date', 'datetime', 'time'].includes(option.type);
    const cleanedValue = ['>=', '<=', '<@'].includes(searchValue.match) && !dateFields
      ? value.replace(/,/g, '.')
      : value;
    searchValue.field = option;
    searchValue.value = cleanedValue;
    searchValue.sub_values = subValuesForSearchValue(searchValue, subValue, cleanedValue);
    searchValue.match = matchByField(column, type);
    searchValue.smiles = smiles;

    if (['>=', '<=', '<@'].includes(searchValue.match)) {
      searchValue.validationState = checkValueForNumber(option.label, cleanedValue);
    }

    if (type === 'system-defined' && searchValue.unit === '') {
      const units = optionsForSelect(option);
      searchValue.unit = units[0] ? units[0].label : '';
    }

    if (column.indexOf('temperature') !== -1 && value !== '' && value !== 0 && value !== '0') {
      searchValue = availableOptionsForTemperature(searchValue, value, searchValue.unit);
    }

    if (value === 'others' && option.type === 'select') {
      searchValue.available_options = [];
      optionsForSelect(option).map((object) => {
        if (object.value !== '' && object.value !== 'others') {
          searchValue.available_options.push(object);
        }
      });
    }

    const searchSubValuesLength = searchValue.sub_values.length >= 1
      ? Object.keys(searchValue.sub_values[0]).length
      : 0;
    const typesWithSubValues = ['input-group', 'table'];

    if (((value === '' || value === false || value === null) && !typesWithSubValues.includes(type))
      || (searchSubValuesLength === 0 && typesWithSubValues.includes(type) && value === '')) {
      searchStore.removeDetailSearchValue(column);
    } else {
      searchStore.addDetailSearchValue(column, searchValue);
    }
  };

  const handleSubFieldChanged = (id, option, column, type) => (e) => {
    const sub_values = { id, value: e.target.value };
    setSearchStoreValues(e.target.value, option, column, type, sub_values, '');
  };

  const handleTableFieldChanged = (id, option, column, type) => (e) => {
    const { value } = e.target;
    let subValue = {};
    const optionField = option.sub_fields.find((f) => f.id === id);
    const searchValue = searchValueByStoreOrDefaultValue(column);

    if (optionField.value_system) {
      const valueSystem = searchValue.sub_values.length >= 1 && searchValue.sub_values[0][id]
        ? searchValue.sub_values[0][id].value_system
        : optionField.value_system;
      subValue = { id, value: { value, value_system: valueSystem } };
    } else {
      subValue = { id, value };
    }
    setSearchStoreValues(e.target.value, option, column, type, subValue, '');
  };

  const handleFieldChanged = (option, column, type) => (e) => {
    const value = valueByType(type, e);
    const smiles = column === 'solvent_smiles' ? e.value.smiles : '';

    if (column === 'datasets_type') {
      const datasetValues = searchStore.detailSearchValues.filter((f) => (
        Object.keys(f)[0].startsWith('datasets_') && Object.keys(f)[0] !== 'datasets_type'
      ));
      datasetValues.map((d) => {
        searchStore.removeDetailSearchValue(Object.keys(d)[0]);
      });
    }

    setSearchStoreValues(value, option, column, type, {}, smiles);
  };

  const changeUnit = (units, value, column, option, subFieldId) => () => {
    const activeUnitIndex = units.findIndex((f) => f.label.replace('°', '') === value || f.label === value);
    const nextUnitIndex = activeUnitIndex === units.length - 1 ? 0 : activeUnitIndex + 1;
    const newUnit = units[nextUnitIndex].label;
    const searchValue = searchValueByStoreOrDefaultValue(column);

    if (option.sub_fields && subFieldId) {
      if (searchValue.sub_values.length >= 1 && searchValue.sub_values[0][subFieldId]) {
        searchValue.sub_values[0][subFieldId].value_system = newUnit;
      } else if (searchValue.sub_values.length >= 1 && !searchValue.sub_values[0][subFieldId]) {
        searchValue.sub_values[0][subFieldId] = { value: '', value_system: newUnit };
      } else {
        searchValue.sub_values.push({ [subFieldId]: { value: '', value_system: newUnit } });
      }
    }

    if (column.indexOf('temperature') !== -1 && searchValue.value !== '') {
      const nextValue = searchValue.available_options.find((v) => newUnit.indexOf(v.unit) !== -1);
      searchValue.value = nextValue.value;
    }
    searchValue.unit = newUnit;

    searchStore.addDetailSearchValue(column, searchValue);
  };

  const labelWithInfo = (option) => {
    let infoButton = '';
    if (option.info) {
      infoButton = (
        <OverlayTrigger
          placement="top"
          overlay={
            <Tooltip id={option.column}>{option.info}</Tooltip>
          }
        >
          <i className="fa fa-info-circle search-info-button" aria-hidden="true" />
        </OverlayTrigger>
      );
    }

    return (
      <Form.Label>{option.label}{infoButton}</Form.Label>
    );
  };

  const datePickerInput = (option, type, selectedValue, column, keyLabel) => {
    const selectedDate = selectedValue ? selectedValue[column].value : null;
    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <DatePicker
          selected={selectedDate}
          onChange={handleFieldChanged(option, column, type)}
          popperPlacement="bottom-start"
          isClearable
          dateFormat="dd-MM-YY"
          wrapperClassName="w-100"
        />
      </Form.Group>
    );
  };

  const dateTimePickerInput = (option, type, selectedValue, column, keyLabel) => {
    const selectedDate = selectedValue ? selectedValue[column].value : null;
    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <DatePicker
          isClearable
          showTimeSelect
          timeFormat="HH:mm"
          timeIntervals={15}
          timeCaption="Time"
          dateFormat="dd/MM/yyyy HH:mm"
          placeholderText="dd/MM/YYYY HH:mm"
          popperPlacement="bottom-end"
          selected={selectedDate}
          onChange={handleFieldChanged(option, column, type)}
          wrapperClassName="w-100"
        />
      </Form.Group>
    );
  };

  const textInput = (option, type, selectedValue, column, keyLabel) => {
    const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;
    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <Form.Control
          id={`input_${column}`}
          type="text"
          key={`${column}-${keyLabel}`}
          value={selectedValue ? selectedValue[column].value : ''}
          onChange={handleFieldChanged(option, column, type)}
          className={validationState}
        />
      </Form.Group>
    );
  };

  const textareaInput = (option, type, selectedValue, column, keyLabel) => {
    const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;

    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <Form.Control
          as="textarea"
          key={`${column}-${keyLabel}`}
          value={selectedValue ? selectedValue[column].value : ''}
          rows={3}
          onChange={handleFieldChanged(option, column, type)}
          className={validationState}
        />
      </Form.Group>
    );
  };

  const checkboxInput = (option, type, selectedValue, column, keyLabel) => (
      <Form.Check
        key={`${column}-${keyLabel}`}
        type="checkbox"
        id={`checkbox-${column}-${keyLabel}`}
        checked={selectedValue ? selectedValue[column].value : false}
        onChange={handleFieldChanged(option, column, type)}
        label={option.label}
      />
    );

  const selectInput = (option, type, selectedValue, columnName, keyLabel) => {
    const options = optionsForSelect(option);
    return (
      <Form.Group key={`${columnName}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <Select
          name={columnName}
          key={`${columnName}-${keyLabel}`}
          options={options}
          onChange={handleFieldChanged(option, columnName, type)}
          value={selectedValue ? options.filter((f) => f.value === selectedValue[columnName].value) : ''}
        />
      </Form.Group>
    );
  };

  const menuLabel = (option, field) => {
    const index = searchStore.openedAddonSelect.findIndex((object) => object[field] !== undefined);
    let { label } = option;

    if (index !== -1 && searchStore.openedAddonSelect[index][field] && option?.description) {
      label = `${option.label} ${option.description}`;
    }
    return label;
  };

  const changeMenuStatus = (field, value) => {
    searchStore.setOpenedAddonSelect(field, value);
  };

  const selectInputForAddOn = (option, type, keyLabel) => {
    const options = optionsForSelect(option);
    const columnName = option.addon;
    const selectedValue = searchStore.detailSearchValues.find((f) => Object.keys(f).indexOf(columnName) !== -1);

    return (
      <Select
        name={columnName}
        key={`${columnName}-${keyLabel}`}
        options={options}
        value={selectedValue ? options.filter((f) => f.value === selectedValue[columnName].value) : ''}
        className={'select-in-inputgroup-text hide-border'}
        classNamePrefix={'select-in-inputgroup-text hide-border'}
        placeholder="Type"
        getOptionLabel={(addOnOption) => menuLabel(addOnOption, columnName)}
        onMenuOpen={() => changeMenuStatus(columnName, true)}
        onMenuClose={() => changeMenuStatus(columnName, false)}
        onChange={handleFieldChanged(option, columnName, 'select')}
      />
    );
  };

  const solventOptions = Object.keys(ionic_liquids).reduce(
    (solvents, ionicLiquid) => solvents.concat({
      label: ionicLiquid,
      value: {
        external_label: ionicLiquid,
        smiles: ionic_liquids[ionicLiquid],
        density: 1.0
      }
    }), FieldOptions.defaultMultiSolventsSmilesOptions
  );

  const solventSelect = (option, type, selectedValue, columnName, keyLabel) => {
    const options = solventOptions;
    options.unshift({ label: '', value: '' });
    return (
      <Form.Group key={`${columnName}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <Select
          name={columnName}
          key={`${columnName}-${keyLabel}`}
          options={solventOptions}
          onChange={handleFieldChanged(option, columnName, type)}
          value={selectedValue ? solventOptions.filter((f) => f.label === selectedValue[columnName].value) : ''}
        />
      </Form.Group>
    );
  };

  const filterTreeNode = (input, child) => String(
    child.props.search && child.props.search.toLowerCase()
  ).indexOf(input && input.toLowerCase()) !== -1;

  const rxnoChmosInput = (option, type, selectedValue, column) => {
    const options = type === 'chmos' ? chmos : rxnos;
    return (
      <Form.Group key={`${option.column}-${option.label}-${type}`}>
        {labelWithInfo(option)}
        <TreeSelect
          key={option.column}
          showSearch={true}
          value={selectedValue ? selectedValue[column].value : ''}
          treeData={options}
          placeholder="Select type"
          dropdownStyle={{ maxHeight: '250px', zIndex: '800000' }}
          allowClear
          onChange={handleFieldChanged(option, column, type)}
          filterTreeNode={filterTreeNode}
        />
      </Form.Group>
    );
  };

  const textWithAddOnInput = (option, type, selectedValue, keyLabel) => {
    const column = option.column || option.field;
    const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;
    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <InputGroup>
          <Form.Control
            id={`input_${column}`}
            type="text"
            key={`${column}-${keyLabel}`}
            value={selectedValue ? selectedValue[column].value : ''}
            onChange={handleFieldChanged(option, column, type)}
            className={validationState}
          />
          <InputGroup.Text>{option.addon}</InputGroup.Text>
        </InputGroup>
      </Form.Group>
    );
  };

  const textWithAddOnSelectInput = (option, type, selectedValue, keyLabel) => {
    const column = option.column || option.field;
    const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;
    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <InputGroup>
          <InputGroup.Text className="p-0 m-0 overflow-hidden">
            {selectInputForAddOn(option, type, keyLabel)}
          </InputGroup.Text>
          <Form.Control
            id={`input_${column}`}
            type="text"
            key={`${column}-${keyLabel}`}
            value={selectedValue ? selectedValue[column].value : ''}
            onChange={handleFieldChanged(option, column, type)}
            className={validationState}
          />
        </InputGroup>
      </Form.Group>
    );
  };

  const ButtonOrAddOn = (units, value, column, option, subFieldId) => {
    if (units.length > 1) {
      return (
        <Button key={units} variant="light"
          dangerouslySetInnerHTML={{ __html: value }}
          onClick={changeUnit(units, value, column, option, subFieldId)} />
      );
    }
      return (
        <InputGroup.Text dangerouslySetInnerHTML={{ __html: value }} />
      );

  };

  const systemDefinedInput = (option, type, selectedValue, column, keyLabel) => {
    const units = optionsForSelect(option);
    const defaultUnit = units[0] ? units[0].label : '';
    const value = selectedValue ? selectedValue[column].unit : defaultUnit;
    const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;
    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`}>
        {labelWithInfo(option)}
        <InputGroup>
          <Form.Control
            id={`input_${column}`}
            type="text"
            key={`${column}-${keyLabel}`}
            value={selectedValue ? selectedValue[column].value : ''}
            onChange={handleFieldChanged(option, column, type)}
            className={validationState}
          />
          {ButtonOrAddOn(units, value, column, option, '')}
        </InputGroup>
      </Form.Group>
    );
  };

  const inputGroupInput = (option, type, selectedValue, column, keyLabel) => {
    const subFields = [];
    option.sub_fields.map((field) => {
      if (field.type === 'label') {
        subFields.push(<InputGroup.Text key={field.id}>{field.value}</InputGroup.Text>);
      }
      if (field.type === 'text') {
        const subValue = selectedValue && selectedValue[column].sub_values[0][field.id] !== undefined
          ? selectedValue[column].sub_values[0][field.id]
          : '';
        subFields.push(
          <Form.Control
            className="g_input_group"
            key={field.id}
            type={field.type}
            name={field.id}
            value={subValue}
            onChange={handleSubFieldChanged(field.id, option, column, type)}
          />
        );
      }
    });

    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`} className="sub-group-with-addon-2col">
        {labelWithInfo(option)}
        <InputGroup>
          {subFields}
        </InputGroup>
      </Form.Group>
    );
  };

  const tableInputFields = (option, type, selectedValue, column, keyLabel) => {
    const subFields = [];

    option.sub_fields.map((field) => {
      const condition =
        selectedValue && selectedValue[column].sub_values !== undefined
        && selectedValue[column].sub_values[0][field.id] !== undefined;
      let selectedFieldValue = condition ? selectedValue[column].sub_values[0][field.id] : '';
      const selectedUnitValue = typeof selectedFieldValue === 'object'
        ? selectedFieldValue.value_system
        : field.value_system;
      selectedFieldValue = typeof selectedFieldValue === 'object' ? selectedFieldValue.value : selectedFieldValue;
      const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;
      const units = optionsForSelect(field);
      let formElement = '';

      if (field.type === 'text') {
        formElement = (
          <Form.Control
            id={field.id}
            type="text"
            key={field.id}
            value={selectedFieldValue}
            onChange={handleTableFieldChanged(field.id, option, column, type)}
            className={validationState}
          />
        );
      }
      if (field.type === 'system-defined') {
        formElement = (
          <InputGroup>
            <Form.Control
              id={field.id}
              type="text"
              key={field.id}
              value={selectedFieldValue}
              onChange={handleTableFieldChanged(field.id, option, column, type)}
              className={validationState}
            />
            {ButtonOrAddOn(units, selectedUnitValue, column, option, field.id)}
          </InputGroup>
        );
      }
      if (formElement) {
        subFields.push(
          <Form.Group key={`${column}-${keyLabel}-${type}-${field.id}`}>
            <Form.Label>{field.col_name}</Form.Label>
            {formElement}
          </Form.Group>
        );
      }
    });
    return subFields;
  };

  const subGroupWithAddOnFields = (option, type, selectedValue, column, keyLabel) => {
    const subFields = [];

    option.sub_fields.map((field) => {
      const subValue = selectedValue && selectedValue[column].sub_values[0][field.key] !== undefined
        ? selectedValue[column].sub_values[0][field.key]
        : '';
      const validationState = selectedValue !== undefined ? selectedValue[column].validationState : null;
      subFields.push(
        <Form.Group
          key={`${column}-${keyLabel}-${field.key}`}
          className={`subfields-with-addon-left-${option.sub_fields.length}`}
        >
          <InputGroup>
            <InputGroup.Text>{field.addon}</InputGroup.Text>
            <Form.Control
              id={`input_${column}_${field.key}`}
              type="text"
              key={`${column}-${keyLabel}-${field.key}`}
              value={subValue}
              onChange={handleSubFieldChanged(field.key, option, column, type)}
              className={validationState}
            />
          </InputGroup>
        </Form.Group>
      );
    });

    return (
      <Form.Group key={`${column}-${keyLabel}-${type}`} className="sub-group-with-addon-2col">
        {labelWithInfo(option)}
        <Form.Group className="grouped-sub-fields">
          {subFields}
        </Form.Group>
      </Form.Group>
    );
  };

  const componentHeadline = (label, i, className) => {
    if (label === '') { return ''; }

    return (
      <div className={className} key={`${label}-${i}`}>{label}</div>
    );
  };

  const columnName = (option) => {
    const multi_fields = [
      'stereo', 'xref', 'solvent', 'body', 'operators', 'setup_descriptions', 'ontologies',
      'planned_maintenance', 'unexpected_maintenance'
    ];
    let column = option.column || option.field;
    if (multi_fields.includes(option.column)) {
      column = option.opt_type ? `${option.column}_${option.opt_type}_${option.opt}` : `${option.column}_${option.opt}`;
    }
    column = option.key !== undefined ? `${column}_${option.key}` : column;
    return column;
  };

  const fieldsByType = (option, fields, keyLabel, i) => {
    const column = columnName(option);
    const selectedValue = searchStore.detailSearchValues.find((f) => Object.keys(f).indexOf(column) !== -1);

    switch (option.type) {
      case 'text':
      case 'textarea':
      case 'formula-field':
        fields.push(textInput(option, 'text', selectedValue, column, keyLabel));
        break;
      case 'sequence-textarea':
        fields.push(textareaInput(option, 'textarea', selectedValue, column, keyLabel));
        break;
      case 'checkbox':
        fields.push(checkboxInput(option, 'checkbox', selectedValue, column, keyLabel));
        break;
      case 'select':
        fields.push(selectInput(option, 'select', selectedValue, column, keyLabel));
        break;
      case 'textWithAddOn':
        fields.push(textWithAddOnInput(option, 'textWithAddOn', selectedValue, keyLabel));
        break;
      case 'textWithAddOnSelect':
        fields.push(textWithAddOnSelectInput(option, 'textWithAddOnSelect', selectedValue, keyLabel));
        break;
      case 'rxnos':
      case 'chmos':
        fields.push(rxnoChmosInput(option, option.type, selectedValue, column));
        break;
      case 'system-defined':
        fields.push(systemDefinedInput(option, 'system-defined', selectedValue, column, keyLabel));
        break;
      case 'input-group':
        fields.push(inputGroupInput(option, 'input-group', selectedValue, column, keyLabel));
        break;
      case 'table':
        fields.push(componentHeadline(option.label, 'table', 'detail-search-headline'));
        fields.push(tableInputFields(option, 'table', selectedValue, column, keyLabel));
        break;
      case 'subGroupWithAddOn':
        fields.push(subGroupWithAddOnFields(option, 'subGroupWithAddOn', selectedValue, column, keyLabel));
        break;
      case 'solventSelect':
        fields.push(solventSelect(option, 'solventSelect', selectedValue, column, keyLabel));
        break;
      case 'date':
        fields.push(datePickerInput(option, option.type, selectedValue, column, keyLabel));
        break;
      case 'datetime':
        fields.push(dateTimePickerInput(option, option.type, selectedValue, column, keyLabel));
        break;
      case 'spacer':
        fields.push(<div className="form-group" key={`empty-column-${i}`}></div>);
        break;
      case 'headline':
        fields.push(componentHeadline(option.label, 'headline', 'detail-search-headline'));
        break;
      case 'segment-headline':
        fields.push(componentHeadline(option.label, 'segment-headline', 'detail-search-segment-headline'));
        break;
      case 'hr':
        fields.push(<hr className='content-spacer' key={`spacer-${i}`} />);
        break;
      default:
        fields.push(textInput(option, 'text', selectedValue, column, keyLabel));
        break;
    }
    return fields;
  };

  const mapOptions = (options, fields) => {
    options.map((field, i) => {
      if (field.cond_fields && field.cond_fields.length >= 1) {
        const key = field.cond_fields[0].field;
        const valueFulfilled = searchStore.detailSearchValues.filter((value) => (
          value[key] && value[key].value === field.cond_fields[0].value
        ));
        if (valueFulfilled.length === 0) { return; }
      }

      if (Array.isArray(field.value)) {
        if (field.label) {
          fields.push(componentHeadline(field.label, i, 'detail-search-headline'));
        } else if (i !== 0 && field.value[0].type !== 'table') {
          const spacerKey = field.value[0].column || field.value[0].field || field.value[0].key;
          fields.push(<hr className='content-spacer' key={`spacer-${spacerKey}`} />);
        }

        field.value.map((option) => {
          fieldsByType(option, fields, field.label, i);
        });
      } else {
        fieldsByType(field.value, fields, selection.table, i);
      }
    });
    return fields;
  };

  const handleSelectTab = (e) => {
    searchStore.changeActiveTabKey(e * 1);
  };

  const addTabToTabFields = (title, value, i, tabFields) => {
    tabFields.push(
      <Tab
        eventKey={i}
        title={title}
        key={`tab-${title.toLowerCase().replace(' ', '-')}-${i}`}
      >
        <Form className="detail-search-form" noValidate>
          {mapOptions(value, [])}
        </Form>
      </Tab>
    );
    return tabFields;
  };

  const FormElementTabs = () => {
    const tabFields = [];

    if (fieldsByTab.length >= 1) {
      fieldsByTab.map((field, i) => {
        addTabToTabFields(field.label, field.value, i, tabFields);
      });
    }

    return (
      <Tabs
        activeKey={searchStore.activeTabKey}
        transition={false}
        onSelect={handleSelectTab}
        id="detail-search-element-tabs"
        className="detail-search-element-tabs"
        key="form-element-tabs"
        navbar={false}
      >
        {tabFields}
      </Tabs>
    );
  };

  return (
    <div className='detail-search-content'>
      {FormElementTabs()}
    </div>
  );
};
export default observer(DetailSearch);
