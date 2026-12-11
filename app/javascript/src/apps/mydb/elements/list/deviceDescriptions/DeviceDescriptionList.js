import React, { useContext, useCallback } from 'react';
import PropTypes from 'prop-types';

import ElementCollectionLabels from 'src/apps/mydb/elements/labels/ElementCollectionLabels';
import CommentIcon from 'src/components/comments/CommentIcon';
import ImageModal from 'src/components/common/ImageModal';
import ElementGroupsRenderer from 'src/apps/mydb/elements/list/renderers/ElementGroupsRenderer';

import { observer } from 'mobx-react';
import { StoreContext } from 'src/stores/mobx/RootStore';
import DeviceDescription from 'src/models/DeviceDescription';

// The group of a device description by one of its fields. A field never filled in comes back as null
// (e.g. serial_number, the default grouping): it is grouped as '[empty]' and must not crash the list.
export const groupKeyOrEmpty = (key) => (
  key === undefined || key === null || key.length === 0 ? '[empty]' : key
);

function ListItemHeader({
  group,
  getGroupKey,
  groupedByValue
}) {
  const groupKey = getGroupKey(group[0]);
  const groupType = group[0].device_class ? `- ${group[0].device_class}` : '';
  const groupDeviceName = group[0].vendor_device_name ? group[0].vendor_device_name : group[0].name;

  let groupName = groupedByValue === 'short_label' ? group[0].short_label : groupKey;
  if (groupKey !== '[empty]' && groupKey !== '[other]' && !groupedByValue.includes('ontology')) {
    groupName = `${groupDeviceName} - ${groupKey} ${groupType}`;
  } else if (groupKey === '[empty]') {
    const emptyType = groupedByValue.includes('ontology') ? 'ontology' : 'serial no';
    groupName = `[missing ${emptyType}]`;
  }

  return (
    <div className="fw-bold fs-5">{groupName}</div>
  );
}

ListItemHeader.propTypes = {
  group: PropTypes.arrayOf(PropTypes.instanceOf(DeviceDescription)).isRequired,
  getGroupKey: PropTypes.func.isRequired,
  groupedByValue: PropTypes.string.isRequired,
};

function ListItem({ element, showDetails }) {
  return (
    <div
      className="d-flex justify-content-between align-items-start"
      onClick={showDetails}
      role="button"
    >
      <div className="d-flex flex-column gap-1 flex-grow-1">
        <div>{element.title()}</div>
        <div className="d-flex gap-1 align-items-center">
          <CommentIcon commentCount={element.comment_count} />
          <ElementCollectionLabels element={element} />
        </div>
      </div>
      {element.previewAttachment && (
        <div className="attachment-row-image ms-2">
          <ImageModal attachment={element.previewAttachment} popObject={{}} placement="left" />
        </div>
      )}
    </div>
  );
}

ListItem.propTypes = {
  element: PropTypes.instanceOf(DeviceDescription).isRequired,
  showDetails: PropTypes.func.isRequired,
};

function DeviceDescriptionList({
  elements,
}) {
  const deviceDescriptionsStore = useContext(StoreContext).deviceDescriptions;
  const groupedByValue = deviceDescriptionsStore.list_grouped_by;

  const getGroupKey = useCallback((element) => {
    switch (groupedByValue) {
      case 'ontology': {
        const keys = element?.ontologies ? element?.ontologies.map((ontology) => ontology?.data.label).join(' - ') : '';
        return groupKeyOrEmpty(keys);
      }
      case 'ontology_combined': {
        const keys = element?.ontologies ? element?.ontologies.map((ontology) => ontology?.data.label) : '';
        const sortedKeys = keys ? keys.sort().join(' - ') : '';
        return groupKeyOrEmpty(sortedKeys);
      }
      case 'short_label':
        return groupKeyOrEmpty(element.ancestor_ids[0] || element.id);
      default:
        return groupKeyOrEmpty(element[groupedByValue]);
    }
  }, [groupedByValue]);

  return (
    <ElementGroupsRenderer
      type="device_description"
      elements={elements}
      getGroupKey={getGroupKey}
      renderGroupHeader={(group) => (
        <ListItemHeader
          group={group}
          getGroupKey={getGroupKey}
          groupedByValue={groupedByValue}
        />
      )}
      renderGroupItem={(element, showDetails) => (
        <ListItem
          element={element}
          showDetails={showDetails}
        />
      )}
    />
  );
}

DeviceDescriptionList.propTypes = {
  elements: PropTypes.arrayOf(PropTypes.instanceOf(DeviceDescription)).isRequired,
};

export default observer(DeviceDescriptionList);
