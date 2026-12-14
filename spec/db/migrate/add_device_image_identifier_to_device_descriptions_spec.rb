# frozen_string_literal: true

require 'rails_helper'

load Rails.root.join('db/migrate/20261214120000_add_device_image_identifier_to_device_descriptions.rb').to_s

RSpec.describe AddDeviceImageIdentifierToDeviceDescriptions do
  let(:connection) { ActiveRecord::Base.connection }
  let(:migration) { described_class.new }

  before do
    connection.execute <<~SQL.squish
      CREATE TEMPORARY TABLE device_descriptions (
        id serial PRIMARY KEY, deleted_at timestamp, updated_at timestamp DEFAULT CURRENT_TIMESTAMP, log_data jsonb
      )
    SQL
    connection.execute <<~SQL.squish
      CREATE TEMPORARY TABLE attachments (
        id serial PRIMARY KEY, attachable_id integer, attachable_type varchar,
        identifier uuid, deleted_at timestamp, attachment_data jsonb
      )
    SQL
    connection.execute <<~SQL.squish
      CREATE TRIGGER device_image_logidze BEFORE INSERT OR UPDATE ON device_descriptions
      FOR EACH ROW WHEN (COALESCE(current_setting('logidze.disabled', true), '') <> 'on')
      EXECUTE FUNCTION public.logidze_logger('null', 'updated_at')
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (deleted_at)
      VALUES (NULL), (NULL), ('2026-12-01'), (NULL), (NULL)
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO attachments (attachable_id, attachable_type, identifier, attachment_data, deleted_at)
      VALUES
        (1, 'DeviceDescription', '00000000-0000-4000-8000-000000000001',
          '{"metadata":{"mime_type":"application/pdf"}}', NULL),
        (1, 'DeviceDescription', '00000000-0000-4000-8000-000000000002',
          '{"metadata":{"mime_type":"image/jpeg"}}', NULL),
        (1, 'DeviceDescription', '00000000-0000-4000-8000-000000000003',
          '{"metadata":{"mime_type":"image/png"}}', NULL),
        (2, 'DeviceDescription', '00000000-0000-4000-8000-000000000004',
          '{"metadata":{"mime_type":"image/png"}}', '2026-12-01'),
        (3, 'DeviceDescription', '00000000-0000-4000-8000-000000000005',
          '{"metadata":{"mime_type":"image/png"}}', NULL),
        (4, 'Container', '00000000-0000-4000-8000-000000000006',
          '{"metadata":{"mime_type":"image/png"}}', NULL),
        (5, 'DeviceDescription', '00000000-0000-4000-8000-000000000007', NULL, NULL)
    SQL
  end

  after do
    connection.execute('DROP TABLE IF EXISTS pg_temp.attachments')
    connection.execute('DROP TABLE IF EXISTS pg_temp.device_descriptions')
  end

  it 'selects the first live image, including deleted devices, without changing history or attachments' do
    original_rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a
    original_attachments = connection.select_all('SELECT * FROM attachments ORDER BY id').to_a

    migration.suppress_messages { migration.up }
    rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a

    expected = ['00000000-0000-4000-8000-000000000002', nil, '00000000-0000-4000-8000-000000000005', nil, nil]
    expect(rows.pluck('device_image_identifier')).to eq(expected)
    expect(rows.map { |row| row.except('device_image_identifier') }).to eq(original_rows)
    expect(connection.select_all('SELECT * FROM attachments ORDER BY id').to_a).to eq(original_attachments)
  end

  it 'leaves a new device without a selected image' do
    migration.suppress_messages { migration.up }

    row = connection.select_one('INSERT INTO device_descriptions DEFAULT VALUES RETURNING device_image_identifier')

    expect(row['device_image_identifier']).to be_nil
  end

  it 'rolls back without changing existing device history or attachments' do
    original_rows = connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a
    original_attachments = connection.select_all('SELECT * FROM attachments ORDER BY id').to_a

    migration.suppress_messages do
      migration.up
      migration.down
    end

    expect(connection.select_all('SELECT * FROM device_descriptions ORDER BY id').to_a).to eq(original_rows)
    expect(connection.select_all('SELECT * FROM attachments ORDER BY id').to_a).to eq(original_attachments)
  end
end
