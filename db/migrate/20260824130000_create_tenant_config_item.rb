# frozen_string_literal: true

class CreateTenantConfigItem < ActiveRecord::Migration[7.2]
  def change
    create_table :tenant_config_items do |t|
      t.string :key, null: false, index: { unique: true }
      t.jsonb :unencrypted_value
      t.jsonb :encrypted_value
      t.references :updated_by, foreign_key: { to_table: :users }
      t.timestamps
    end
  end
end
