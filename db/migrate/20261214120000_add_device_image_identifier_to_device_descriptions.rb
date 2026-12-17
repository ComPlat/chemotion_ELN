# frozen_string_literal: true

class AddDeviceImageIdentifierToDeviceDescriptions < ActiveRecord::Migration[6.1]
  def up
    add_column :device_descriptions, :device_image_identifier, :string

    # Preserve the image previously shown in Properties without adding history entries.
    execute "SET LOCAL logidze.disabled = 'on'"
    execute <<~SQL.squish
      UPDATE device_descriptions
      SET device_image_identifier = images.identifier::text
      FROM (
        SELECT DISTINCT ON (attachable_id) attachable_id, identifier
        FROM attachments
        WHERE attachable_type = 'DeviceDescription'
          AND deleted_at IS NULL
          AND attachment_data #>> '{metadata,mime_type}' LIKE 'image/%'
        ORDER BY attachable_id, id
      ) images
      WHERE device_descriptions.id = images.attachable_id
    SQL
  end

  def down
    remove_column :device_descriptions, :device_image_identifier
  end
end
