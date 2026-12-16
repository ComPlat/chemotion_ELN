# frozen_string_literal: true

class CreateAiGenerations < ActiveRecord::Migration[6.1]
  def self.up
    return if table_exists?(:ai_generations)

    create_table :ai_generations do |t|
      t.integer :user_id, null: false
      t.string :kind, null: false
      t.string :status, null: false, default: 'queued'
      t.string :label
      t.string :klass_uuid
      t.text :error
      t.datetime :finished_at
      t.datetime :acknowledged_at
      t.timestamps
    end

    add_index :ai_generations, %i[user_id acknowledged_at]
  end

  def self.down
    drop_table :ai_generations if table_exists?(:ai_generations)
  end
end
