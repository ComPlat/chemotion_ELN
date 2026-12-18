# frozen_string_literal: true

class AddUniqueIndexToVocabularies < ActiveRecord::Migration[6.1]
  INDEX_NAME = 'index_vocabularies_on_field_live'

  def self.up
    return unless table_exists?(:vocabularies)

    execute(<<~SQL.squish)
      UPDATE vocabularies SET deleted_at = NOW()
      WHERE deleted_at IS NULL
        AND id IN (
          SELECT id FROM (
            SELECT id, ROW_NUMBER() OVER (
              PARTITION BY name, source, source_id, layer_id ORDER BY id DESC
            ) AS position
            FROM vocabularies
            WHERE deleted_at IS NULL
              AND name IS NOT NULL AND source IS NOT NULL
              AND source_id IS NOT NULL AND layer_id IS NOT NULL
          ) ranked
          WHERE position > 1
        )
    SQL

    add_index :vocabularies, %i[name source source_id layer_id],
              unique: true, where: 'deleted_at IS NULL', name: INDEX_NAME
  end

  def self.down
    return unless table_exists?(:vocabularies)

    remove_index :vocabularies, name: INDEX_NAME, if_exists: true
  end
end
