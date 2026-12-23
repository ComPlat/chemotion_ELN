# frozen_string_literal: true

class AddUniqueIndexToElementsWellplates < ActiveRecord::Migration[6.1]
  INDEX_NAME = 'index_elements_wellplates_on_element_and_wellplate_live'

  def self.up
    return unless table_exists?(:elements_wellplates)
    return if index_exists?(:elements_wellplates, %i[element_id wellplate_id], name: INDEX_NAME)

    execute(<<~SQL.squish)
      UPDATE elements_wellplates SET deleted_at = NOW(), updated_at = NOW()
      WHERE deleted_at IS NULL
        AND id IN (
          SELECT id FROM (
            SELECT id, ROW_NUMBER() OVER (
              PARTITION BY element_id, wellplate_id ORDER BY id
            ) AS position
            FROM elements_wellplates
            WHERE deleted_at IS NULL
          ) ranked
          WHERE position > 1
        )
    SQL

    add_index :elements_wellplates, %i[element_id wellplate_id],
              unique: true, where: 'deleted_at IS NULL', name: INDEX_NAME
  end

  def self.down
    return unless table_exists?(:elements_wellplates)

    remove_index :elements_wellplates, name: INDEX_NAME, if_exists: true
  end
end
