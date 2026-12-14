import React from 'react';
import PropTypes from 'prop-types';
import { Form } from 'react-bootstrap';
import { RELATION_GROUPS } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';

const GROUP_LABELS = {
  splits: 'Splits',
  reactions: 'Reactions',
  wellplates: 'Wellplates',
  researchPlans: 'Research plans',
  screens: 'Screens',
  genericElements: 'Generic elements',
  references: 'References',
};

const ElementGraphRelationFilter = ({ hiddenGroups, onChange }) => {
  const toggle = (group) => {
    onChange(
      hiddenGroups.includes(group)
        ? hiddenGroups.filter((g) => g !== group)
        : [...hiddenGroups, group]
    );
  };

  return (
    <div className="element-graph-relation-filter d-flex flex-wrap align-items-center">
      {Object.keys(RELATION_GROUPS).map((group) => (
        <Form.Check
          key={group}
          inline
          type="checkbox"
          id={`element-graph-filter-${group}`}
          label={GROUP_LABELS[group] || group}
          checked={!hiddenGroups.includes(group)}
          onChange={() => toggle(group)}
        />
      ))}
    </div>
  );
};

ElementGraphRelationFilter.propTypes = {
  hiddenGroups: PropTypes.arrayOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
};

export default ElementGraphRelationFilter;
