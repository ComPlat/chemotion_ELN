import React from 'react';
import PropTypes from 'prop-types';
import { ElementIcon as BaseElementIcon } from 'chem-generic-ui';

export function resolveElementIconClass({
  element,
} = {}) {
  if (element && element.element_klass && element.element_klass.icon_name) {
    return element.element_klass.icon_name;
  }

  if (element && element.icon_name) {
    return element.icon_name;
  }

  const resolvedType = element && (element.element_type || element.type);
  if (resolvedType) return `icon-${String(resolvedType).toLowerCase()}`;

  return 'fa fa-file-o';
}

export default function ElementIcon({
  element,
  className,
  title,
}) {
  const resolvedClassName = resolveElementIconClass({
    element,
  });

  return <BaseElementIcon iconName={resolvedClassName} title={title} className={className} />;
}

ElementIcon.propTypes = {
  element: PropTypes.shape({
    type: PropTypes.string,
    element_type: PropTypes.string,
    icon_name: PropTypes.string,
    element_klass: PropTypes.shape({
      icon_name: PropTypes.string,
    }),
  }),
  className: PropTypes.string,
  title: PropTypes.string,
};

ElementIcon.defaultProps = {
  element: null,
  className: null,
  title: null,
};
