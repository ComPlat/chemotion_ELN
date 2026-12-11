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
        vendor_url varchar, deleted_at timestamp
      )
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (application_name, application_version, vendor_url, deleted_at)
      VALUES ('Control', '1.2', 'https://vendor.example', NULL),
             (NULL, '2.0', NULL, '2026-01-01'),
             ('', NULL, 'https://only-vendor.example', NULL)
    SQL
  end

  after { connection.execute('DROP TABLE IF EXISTS pg_temp.device_descriptions') }

  it 'copies existing names and versions, including deleted records, without changing vendor URLs' do
    migration.suppress_messages { migration.up }
    rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a

    expect(JSON.parse(rows[0]['software'])).to eq([
                                                    { 'role' => '', 'name' => 'Control', 'version' => '1.2',
                                                      'installed' => nil, 'deactivated' => nil, 'comment' => '' },
                                                  ])
    expect(JSON.parse(rows[1]['software']).first).to include('name' => '', 'version' => '2.0')
    expect(rows.pluck('vendor_url')).to eq(['https://vendor.example', nil, 'https://only-vendor.example'])
  end

  it 'leaves devices without legacy software empty and supplies empty format arrays' do
    migration.suppress_messages { migration.up }
    row = connection.select_one('SELECT * FROM device_descriptions WHERE id = 3')

    expect(JSON.parse(row['software'])).to eq([])
    expect(row['data_formats']).to eq('{}')
    expect(row['data_storage_valid_from']).to be_nil
  end

  it 'can roll back without dropping the legacy values' do
    migration.suppress_messages do
      migration.up
      migration.down
    end
    row = connection.select_one('SELECT * FROM device_descriptions WHERE id = 1')

    expect(row).to include('application_name' => 'Control', 'application_version' => '1.2',
                           'vendor_url' => 'https://vendor.example')
    expect(row).not_to have_key('software')
  end
end
