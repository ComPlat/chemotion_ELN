export const genericEditMode = (readOnly) => (readOnly ? false : undefined);

export const isHostReadOnly = (element) => element?.can_update === false;
