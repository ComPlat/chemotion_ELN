# frozen_string_literal: true

require 'rails_helper'

load Rails.root.join('db/migrate/20261211162000_add_data_storage_locations_to_device_descriptions.rb').to_s

RSpec.describe AddDataStorageLocationsToDeviceDescriptions do
  let(:connection) { ActiveRecord::Base.connection }
  let(:migration) { described_class.new }

  before do
    connection.execute <<~SQL.squish
      CREATE TEMPORARY TABLE device_descriptions (
        id serial PRIMARY KEY, data_storage_location varchar, data_storage_valid_from timestamp,
        deleted_at timestamp, updated_at timestamp DEFAULT CURRENT_TIMESTAMP, log_data jsonb
      )
    SQL
    connection.execute <<~SQL.squish
      CREATE TRIGGER storage_locations_logidze BEFORE INSERT OR UPDATE ON device_descriptions
      FOR EACH ROW WHEN (COALESCE(current_setting('logidze.disabled', true), '') <> 'on')
      EXECUTE FUNCTION public.logidze_logger('null', 'updated_at')
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (data_storage_location, data_storage_valid_from, deleted_at)
      VALUES ('/instrument', '2026-12-11 09:30:00.123456', NULL),
             ('', '2026-12-12 11:15:00', NULL),
             ('/archive', NULL, '2026-12-01'),
             (NULL, NULL, NULL)
    SQL
  end

  after { connection.execute('DROP TABLE IF EXISTS pg_temp.device_descriptions') }

  it 'copies locations, timestamp-only entries and deleted records without changing history' do
    original_rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a
    migration.suppress_messages { migration.up }
    rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a

    expected = [
      [{ 'location' => '/instrument', 'link' => '', 'valid_from' => '2026-12-11T09:30:00.123456Z' }],
      [{ 'location' => '', 'link' => '', 'valid_from' => '2026-12-12T11:15:00.000000Z' }],
      [{ 'location' => '/archive', 'link' => '', 'valid_from' => nil }],
      [],
    ]
    expect(rows.map { |row| JSON.parse(row['data_storage_locations']) }).to eq(expected)
    expect(rows.map { |row| row.except('data_storage_locations') }).to eq(original_rows)
  end

  it 'defaults new records to an empty table and rejects null arrays' do
    migration.suppress_messages { migration.up }
    row = connection.select_one('INSERT INTO device_descriptions DEFAULT VALUES RETURNING data_storage_locations')

    expect(JSON.parse(row['data_storage_locations'])).to eq([])
    expect do
      connection.transaction(requires_new: true) do
        connection.execute('INSERT INTO device_descriptions (data_storage_locations) VALUES (NULL)')
      end
    end.to raise_error(ActiveRecord::NotNullViolation)
  end

  it 'can roll back while preserving the original storage values and history' do
    original_rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a
    migration.suppress_messages do
      migration.up
      migration.down
    end

    expect(connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a).to eq(original_rows)
  end
end
