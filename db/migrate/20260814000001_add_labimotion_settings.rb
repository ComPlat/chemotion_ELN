# frozen_string_literal: true

class AddLabimotionSettings < ActiveRecord::Migration[6.1]
  KLASS_TABLES = %w[element_klasses segment_klasses dataset_klasses].freeze

  def up
    KLASS_TABLES.each { |table| add_klass_settings(table) }
    create_user_klass_settings
    create_user_settings
  end

  def down
    drop_table :user_settings if table_exists?(:user_settings)
    drop_table :user_klass_settings if table_exists?(:user_klass_settings)

    KLASS_TABLES.each do |table|
      next unless column_exists?(table, :settings)

      remove_check_constraint table, name: "chk_#{table}_settings"
      remove_column table, :settings
    end
  end

  private

  def add_klass_settings(table)
    return unless table_exists?(table)
    return if column_exists?(table, :settings)

    add_column table, :settings, :jsonb, default: {}, null: false
    add_check_constraint table, "jsonb_typeof(settings) = 'object'", name: "chk_#{table}_settings"
  end

  def create_user_klass_settings
    return if table_exists?(:user_klass_settings)

    create_table :user_klass_settings do |t|
      t.string :klass, null: false
      t.string :klass_identifier, null: false
      t.string :klass_label
      t.jsonb :settings, null: false, default: {}
      t.integer :created_by, null: false
      t.timestamps
    end

    add_index :user_klass_settings, %i[created_by klass klass_identifier],
              unique: true, name: 'index_user_klass_settings_on_user_and_klass'
    add_check_constraint :user_klass_settings, "jsonb_typeof(settings) = 'object'",
                         name: 'chk_user_klass_settings_settings'
  end

  def create_user_settings
    return if table_exists?(:user_settings)

    create_table :user_settings do |t|
      t.integer :user_id, null: false
      t.string :key, null: false
      t.jsonb :settings, null: false, default: {}
      t.timestamps
    end

    add_index :user_settings, %i[user_id key], unique: true,
                                               name: 'index_user_settings_on_user_and_key'
    add_check_constraint :user_settings, "jsonb_typeof(settings) = 'object'",
                         name: 'chk_user_settings_settings'
  end
end
