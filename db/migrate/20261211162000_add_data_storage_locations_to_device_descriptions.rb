# frozen_string_literal: true

class AddDataStorageLocationsToDeviceDescriptions < ActiveRecord::Migration[6.1]
  def up
    add_column :device_descriptions, :data_storage_locations, :jsonb, default: [], null: false

    execute "SET LOCAL logidze.disabled = 'on'"
    execute <<~SQL.squish
      UPDATE device_descriptions
      SET data_storage_locations = jsonb_build_array(jsonb_build_object(
        'location', COALESCE(data_storage_location, ''),
        'link', '',
        'valid_from', to_char(data_storage_valid_from, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      ))
      WHERE COALESCE(data_storage_location, '') <> '' OR data_storage_valid_from IS NOT NULL
    SQL
  end

  def down
    remove_column :device_descriptions, :data_storage_locations
  end
end
