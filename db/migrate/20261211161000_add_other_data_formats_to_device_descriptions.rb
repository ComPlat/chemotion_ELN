# frozen_string_literal: true

class AddOtherDataFormatsToDeviceDescriptions < ActiveRecord::Migration[6.1]
  def change
    add_column :device_descriptions, :data_formats_other, :text
  end
end
