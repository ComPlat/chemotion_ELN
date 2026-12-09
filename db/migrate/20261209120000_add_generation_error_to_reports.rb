# frozen_string_literal: true

class AddGenerationErrorToReports < ActiveRecord::Migration[7.2]
  def change
    add_column :reports, :generation_error, :string
  end
end
