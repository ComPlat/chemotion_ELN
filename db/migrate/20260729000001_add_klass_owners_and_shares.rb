# frozen_string_literal: true

class AddKlassOwnersAndShares < ActiveRecord::Migration[6.1]
  TABLES = %w[element_klasses segment_klasses].freeze
  COLUMNS = %i[created_by created_at].freeze

  SHARE_SOURCES = {
    'ElementKlass' => :element_klasses,
    'SegmentKlass' => :segment_klasses,
    'DatasetKlass' => :dataset_klasses,
  }.freeze

  def up
    TABLES.each do |table|
      next unless table_exists?(table)

      backfill_created_by(table)
      backfill_created_at(table)
    end
    change_columns_null(false)

    create_klass_shares
    seed_klass_share_owners
  end

  def down
    drop_table :klass_shares if table_exists?(:klass_shares)
    change_columns_null(true)
  end

  private

  def backfill_created_by(table)
    return unless column_exists?(table, :created_by)
    return unless any_row?("SELECT 1 FROM #{table} WHERE created_by IS NULL LIMIT 1")

    execute("UPDATE #{table} SET created_by = #{repair_user_id} WHERE created_by IS NULL")
  end

  def backfill_created_at(table)
    return unless column_exists?(table, :created_at)

    execute("UPDATE #{table} SET created_at = COALESCE(updated_at, NOW()) WHERE created_at IS NULL")
  end

  def change_columns_null(null)
    TABLES.each do |table|
      next unless table_exists?(table)

      COLUMNS.each { |column| change_column_null(table, column, null) if column_exists?(table, column) }
    end
  end

  def create_klass_shares
    return if table_exists?(:klass_shares)

    create_table :klass_shares do |t|
      t.string :klass_type, null: false # ElementKlass | SegmentKlass | DatasetKlass
      t.integer :klass_id, null: false
      t.integer :shared_with_id, null: false # users.id — always a Person, never a Group
      t.integer :permission_level, null: false
      t.integer :created_by, null: false # who granted the share (== shared_with_id on create)
      t.datetime :acked_at
      t.timestamps
    end

    add_index :klass_shares, %i[klass_type klass_id shared_with_id],
              unique: true, name: 'index_klass_shares_on_klass_and_user'
    add_index :klass_shares, %i[klass_type klass_id],
              unique: true, where: 'permission_level = 30',
              name: 'index_klass_shares_one_owner_per_klass'
    add_index :klass_shares, :shared_with_id
  end

  def seed_klass_share_owners
    SHARE_SOURCES.each do |klass_type, table|
      next unless table_exists?(table)

      execute(<<~SQL.squish)
        INSERT INTO klass_shares
          (klass_type, klass_id, shared_with_id, permission_level, created_by, created_at, updated_at)
        SELECT '#{klass_type}', id, created_by, 30, created_by, NOW(), NOW()
        FROM #{table}
        WHERE created_by IS NOT NULL
        ON CONFLICT DO NOTHING
      SQL
    end
  end

  def repair_user_id
    if table_exists?(:users)
      id = first_id("SELECT id FROM users WHERE type = 'Admin' ORDER BY (deleted_at IS NOT NULL), id LIMIT 1")
      id ||= first_id('SELECT id FROM users ORDER BY id LIMIT 1')
      return id if id
    end

    raise <<~MSG
      Cannot backfill created_by on #{TABLES.join(' / ')}: templates exist but there is no user
      to attribute them to. Create the system administrator account first, then re-run db:migrate.
    MSG
  end

  def first_id(sql)
    row = execute(sql).first
    row && row['id'].to_i
  end

  def any_row?(sql)
    execute(sql).first.present?
  end
end
