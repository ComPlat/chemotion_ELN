# frozen_string_literal: true

require 'rails_helper'

load Rails.root.join('db/migrate/20261211120000_add_software_and_data_to_device_descriptions.rb').to_s

RSpec.describe AddSoftwareAndDataToDeviceDescriptions do
  let(:connection) { ActiveRecord::Base.connection }
  let(:migration) { described_class.new }

  before do
    # PostgreSQL shadows the real table for this connection, so the migration can
    # run against a pre-feature schema without changing the application's table.
    connection.execute <<~SQL.squish
      CREATE TEMPORARY TABLE device_descriptions (
        id serial PRIMARY KEY, application_name varchar, application_version varchar,
        vendor_url varchar, deleted_at timestamp,
        updated_at timestamp DEFAULT CURRENT_TIMESTAMP, log_data jsonb
      )
    SQL
    connection.execute <<~SQL.squish
      CREATE TRIGGER software_logidze BEFORE INSERT OR UPDATE ON device_descriptions
      FOR EACH ROW WHEN (COALESCE(current_setting('logidze.disabled', true), '') <> 'on')
      EXECUTE FUNCTION public.logidze_logger('null', 'updated_at')
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (application_name, application_version, vendor_url, deleted_at)
      VALUES ('Control', '1.2', 'https://vendor.example', NULL),
             (NULL, '2.0', NULL, '2026-01-01'),
             ('', NULL, 'https://only-vendor.example', NULL),
             ('Analysis', '', '', NULL),
             (NULL, NULL, NULL, NULL)
    SQL
  end

  after { connection.execute('DROP TABLE IF EXISTS pg_temp.device_descriptions') }

  it 'copies legacy software and vendor URLs including deleted records without changing history' do
    original_rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a
    migration.suppress_messages { migration.up }
    rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a

    expected_software = [
      [{ 'role' => '', 'name' => 'Control', 'version' => '1.2',
         'installed' => nil, 'deactivated' => nil, 'comment' => '' }],
      [{ 'role' => '', 'name' => '', 'version' => '2.0',
         'installed' => nil, 'deactivated' => nil, 'comment' => '' }],
      [],
      [{ 'role' => '', 'name' => 'Analysis', 'version' => '',
         'installed' => nil, 'deactivated' => nil, 'comment' => '' }],
      [],
    ]
    expect(rows.map { |row| JSON.parse(row['software']) }).to eq(expected_software)
    expect(rows.map { |row| row['instrument_web_page'] }).to eq(
      ['https://vendor.example', nil, 'https://only-vendor.example', nil, nil],
    )
    expect(rows.map { |row| row.slice(*original_rows.first.keys) }).to eq(original_rows)
  end

  it 'leaves devices without legacy software empty and supplies empty format arrays' do
    migration.suppress_messages { migration.up }
    row = connection.select_one('SELECT * FROM device_descriptions WHERE id = 3')

    expect(JSON.parse(row['software'])).to eq([])
    expect(row['data_formats']).to eq('{}')
    expect(row['data_storage_valid_from']).to be_nil
  end

  it 'defaults new records to empty software and an empty instrument web page' do
    migration.suppress_messages { migration.up }
    row = connection.select_one('INSERT INTO device_descriptions DEFAULT VALUES RETURNING *')

    expect(JSON.parse(row['software'])).to eq([])
    expect(row['instrument_web_page']).to be_nil
  end

  it 'can roll back without changing legacy values or history' do
    original_rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a
    migration.suppress_messages do
      migration.up
      migration.down
    end

    expect(connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a).to eq(original_rows)
  end
end
