# frozen_string_literal: true

# Adds the physical-property columns for the HierarchicalMaterial sample type.
#
# Not added: color, state and particle_size, which are stored in the `xref`
# JSONB (`xref.color`, `xref.physical_state`, `xref.particle_size`).
class AddHierarchicalMaterialPropertiesToSamples < ActiveRecord::Migration[6.1]
  COLUMNS = {
    storage_condition: [:string, 'storage condition of the Hierarchical sample'],
    height: [:float, 'height of the Hierarchical sample (numeric, in cm or mm)'],
    width: [:float, 'width of the Hierarchical sample (numeric, in cm or mm)'],
    length: [:float, 'length of the Hierarchical sample (numeric, in cm or mm)'],
    diameter: [:float, 'diameter of the Hierarchical sample (numeric, in cm or mm)'],
    material: [:string, 'material of the Hierarchical sample'],
    cspi: [:string, 'CSPI of the Hierarchical sample'],
    shape: [:string, 'shape of the Hierarchical sample'],
    sieve_fraction: [:string, 'sieve fraction of the Hierarchical sample'],
    layer_thickness: [:string, 'Layer thickness of the Hierarchical sample'],
    liquid_medium: [:string, 'Liquid medium of the Hierarchical sample'],
    stabilizer: [:string, 'Stabilizer of the Hierarchical sample'],
  }.freeze

  def up
    COLUMNS.each do |name, (type, comment)|
      add_column :samples, name, type, comment: comment unless column_exists?(:samples, name)
    end
  end

  def down
    COLUMNS.each_key do |name|
      remove_column :samples, name if column_exists?(:samples, name)
    end
  end
end
