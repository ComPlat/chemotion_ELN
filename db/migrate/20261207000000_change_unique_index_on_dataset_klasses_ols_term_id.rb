# frozen_string_literal: true

class ChangeUniqueIndexOnDatasetKlassesOlsTermId < ActiveRecord::Migration[6.1]
  INDEX_NAME = 'dataset_klasses_on_ols_term_id_ukey'

  def self.up
    return unless table_exists?(:dataset_klasses)
    return unless index_exists?(:dataset_klasses, :ols_term_id, name: INDEX_NAME)

    remove_index :dataset_klasses, name: INDEX_NAME
    add_index :dataset_klasses, :ols_term_id, unique: true, where: 'deleted_at IS NULL', name: INDEX_NAME
  end

  def self.down
    return unless table_exists?(:dataset_klasses)
    return unless index_exists?(:dataset_klasses, :ols_term_id, name: INDEX_NAME)

    shared = select_value(
      'SELECT ols_term_id FROM dataset_klasses GROUP BY ols_term_id HAVING COUNT(*) > 1 ORDER BY ols_term_id LIMIT 1'
    )
    if shared
      raise ActiveRecord::IrreversibleMigration,
            "More than one dataset template, deleted ones included, uses #{shared}; " \
            "#{INDEX_NAME} cannot cover all rows again."
    end

    remove_index :dataset_klasses, name: INDEX_NAME
    add_index :dataset_klasses, :ols_term_id, unique: true, name: INDEX_NAME
  end
end
