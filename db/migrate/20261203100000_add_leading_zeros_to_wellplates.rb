# frozen_string_literal: true

class AddLeadingZerosToWellplates < ActiveRecord::Migration[6.1]
  def change
    add_column :wellplates, :leading_zeros, :boolean, default: true, null: false
  end
end
