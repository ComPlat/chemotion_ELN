# frozen_string_literal: true

class AddSoftwareAndDataToDeviceDescriptions < ActiveRecord::Migration[6.1]
  def up
    change_table :device_descriptions, bulk: true do |table|
      table.jsonb :software, default: [], null: false
      table.string :remote_service_access
      table.string :data_formats, array: true, default: [], null: false
      table.string :data_storage_location
      table.datetime :data_storage_valid_from
      table.text :data_storage_comment
      table.string :instrument_web_page
    end
  end

  def down
    change_table :device_descriptions, bulk: true do |table|
      table.remove :instrument_web_page, :data_storage_comment, :data_storage_valid_from,
                   :data_storage_location, :data_formats, :remote_service_access, :software
    end
  end
end
