# frozen_string_literal: true

class CreateExtAppTables < ActiveRecord::Migration[6.1]
  def up
    create_ext_app_requests
    create_ext_app_outputs
  end

  def down
    drop_table :ext_app_outputs if table_exists?(:ext_app_outputs)
    drop_table :ext_app_requests if table_exists?(:ext_app_requests)
  end

  private

  def create_ext_app_requests
    return if table_exists?(:ext_app_requests)

    create_table :ext_app_requests do |t|
      t.string :request_id, null: false
      t.string :app, null: false
      t.string :record_type, null: false
      t.integer :record_id, null: false
      t.string :access_token, null: false
      t.integer :state, null: false, default: 0
      t.datetime :expires_at, null: false
      t.datetime :revoked_at
      t.datetime :first_accessed_at
      t.datetime :last_accessed_at
      t.integer :download_count, null: false, default: 0
      t.jsonb :input_metadata, null: false, default: {}
      t.string :resp_message
      t.integer :created_by, null: false
      t.datetime :deleted_at
      t.timestamps
    end

    add_index :ext_app_requests, :access_token, unique: true
    add_index :ext_app_requests, :request_id, unique: true
    add_index :ext_app_requests, %i[app record_type record_id],
              name: 'index_ext_app_requests_on_app_and_record'
    add_index :ext_app_requests, :created_by
    add_index :ext_app_requests, :deleted_at
  end

  def create_ext_app_outputs
    return if table_exists?(:ext_app_outputs)

    create_table :ext_app_outputs do |t|
      t.references :ext_app_request, null: false, index: true, foreign_key: { to_table: :ext_app_requests }
      t.jsonb :output_data, null: false, default: {}
      t.jsonb :skipped, null: false, default: []
      t.datetime :applied_at
      t.integer :applied_by
      t.datetime :deleted_at
      t.timestamps
    end

    add_index :ext_app_outputs, :deleted_at
  end
end
