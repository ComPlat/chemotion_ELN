# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Search::ConditionsForAdvancedSearch do
  let(:connection) { ActiveRecord::Base.connection }

  before do
    # Shadow the application's table on this connection without touching real devices.
    connection.execute <<~SQL.squish
      CREATE TEMPORARY TABLE device_descriptions (
        id integer PRIMARY KEY, name text, application_name text, application_version text, vendor_url text,
        software jsonb DEFAULT '[]', data_formats text[] DEFAULT '{}', data_storage_locations jsonb DEFAULT '[]',
        instrument_web_page text, general_tags text[] DEFAULT '{}', operators jsonb DEFAULT '[]',
        setup_descriptions jsonb DEFAULT '{}', ontologies jsonb DEFAULT '[]',
        planned_maintenance jsonb DEFAULT '[]', unexpected_maintenance jsonb DEFAULT '[]'
      )
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (
        id, name, application_name, application_version, vendor_url, software, data_formats,
        data_storage_locations, instrument_web_page, general_tags, operators, setup_descriptions,
        ontologies, planned_maintenance, unexpected_maintenance
      ) VALUES (
        1, 'Current device', 'Stale control', '1.0', 'https://legacy.example',
        '[{"name":"Velox","version":"3.2"},{"name":"TopSpin","version":"4.5"},{"name":"Velox","version":"3.3"}]',
        ARRAY['Velox (*.emd)', 'TIFF (*.tif)', 'TIFF (*.tif)'],
        '[{"location":"/instrument","link":"https://archive.example"},{"location":"/backup","link":""}]',
        'https://instrument.example', ARRAY['Microscopy'], '[{"name":"Alice"}]',
        '{"setup":[{"vendor_device_name":"Scope"}]}', '[{"data":{"label":"Microscopy"}}]',
        '[{"details":"Calibrate"}]', '[{"details":"Repair"}]'
      )
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (id, name, application_name, instrument_web_page)
      VALUES (2, 'Empty device', 'Velox', 'https://empty.example')
    SQL
    connection.execute <<~SQL.squish
      INSERT INTO device_descriptions (id, name, software, data_formats, data_storage_locations)
      VALUES (3, 'Other device', '[{"name":"Other","version":"8.0"}]', ARRAY['CSV (*.csv)'],
              '[{"location":"/other","link":"https://other.example"}]')
    SQL
  end

  after { connection.execute('DROP TABLE IF EXISTS pg_temp.device_descriptions') }

  def search_filter(column, value, match: '=', link: '', **options)
    { 'link' => link, 'match' => match, 'table' => 'device_descriptions', 'element_id' => 0,
      'field' => { 'column' => column, 'table' => 'device_descriptions' }.merge(options.stringify_keys),
      'value' => value }
  end

  def matching_ids(*filters)
    conditions = described_class.new(params: filters).filter!
    expect(conditions[:error]).to eq('')
    connection.select_values(
      "SELECT device_descriptions.id FROM device_descriptions #{conditions[:joins].join(' ')} " \
      "WHERE #{conditions[:query]} ORDER BY device_descriptions.id",
    ).map(&:to_i)
  end

  [
    ['software', 'name', 'Velox'],
    ['software', 'version', '3.2'],
    ['data_formats', nil, 'TIFF (*.tif)'],
    ['data_storage_locations', 'location', '/backup'],
    ['data_storage_locations', 'link', 'https://archive.example'],
    ['instrument_web_page', nil, 'https://instrument.example'],
  ].each do |column, key, value|
    it "matches #{column} #{key} exactly without duplicate devices" do
      expect(matching_ids(search_filter(column, value, opt: key))).to eq([1])
    end
  end

  it 'matches software case-insensitively without consulting stale legacy values' do
    expect(matching_ids(search_filter('software', 'vELo', opt: 'name', match: 'ILIKE'))).to eq([1])
  end

  it 'matches individual format entries partially' do
    expect(matching_ids(search_filter('data_formats', 'tif', match: 'ILIKE'))).to eq([1])
  end

  [
    %w[software name Velox],
    ['data_formats', nil, 'TIFF'],
    %w[data_storage_locations location /backup],
  ].each do |column, key, value|
    it "requires no matching entries for negative #{column} searches, including empty arrays" do
      expect(matching_ids(search_filter(column, value, opt: key, match: 'NOT ILIKE'))).to eq([2, 3])
    end
  end

  it 'does not discard devices with empty software when another OR condition matches' do
    expect(matching_ids(search_filter('software', 'Velox', opt: 'name'),
                        search_filter('instrument_web_page', 'https://empty.example', link: 'OR'))).to eq([1, 2])
  end

  it 'combines different array fields without losing matches or duplicating devices' do
    expect(matching_ids(search_filter('software', 'Velox', opt: 'name'),
                        search_filter('data_formats', 'CSV (*.csv)', link: 'OR'))).to eq([1, 3])
    expect(matching_ids(search_filter('software', 'Velox', opt: 'name'),
                        search_filter('data_storage_locations', '/backup', opt: 'location', link: 'AND'))).to eq([1])
  end

  it 'matches any supplied partial value and excludes all of them for a negative search' do
    expect(matching_ids(search_filter('software', "Velox\nOther", opt: 'name', match: 'ILIKE'))).to eq([1, 3])
    expect(matching_ids(search_filter('software', "Velox\nOther", opt: 'name', match: 'NOT ILIKE'))).to eq([2])
  end

  it 'stops matching cleared software even when the legacy column still contains that name' do
    connection.execute("UPDATE device_descriptions SET software = '[]', application_name = 'Velox' WHERE id = 1")

    expect(matching_ids(search_filter('software', 'Velox', opt: 'name'))).to eq([])
  end

  it 'treats SQL-like search text as a literal' do
    expect(matching_ids(search_filter('software', "Velox' OR 1=1 --", opt: 'name', match: 'ILIKE'))).to eq([])
  end

  it 'escapes LIKE wildcards in software values' do
    software = connection.quote([{ name: 'Control_100%' }].to_json)
    connection.execute("UPDATE device_descriptions SET software = #{software}::jsonb WHERE id = 1")

    expect(matching_ids(search_filter('software', '_100%', opt: 'name', match: 'ILIKE'))).to eq([1])
    expect(matching_ids(search_filter('software', 'Control_100X', opt: 'name', match: 'ILIKE'))).to eq([])
  end

  it 'handles malformed historical JSON as an empty software table' do
    connection.execute("UPDATE device_descriptions SET software = '{}' WHERE id = 2")

    expect(matching_ids(search_filter('software', 'Velox', opt: 'name'))).to eq([1])
    expect(matching_ids(search_filter('software', 'Velox', opt: 'name', match: 'NOT ILIKE'))).to eq([2, 3])
  end

  [
    ['name', nil, 'Current device', {}],
    ['application_name', nil, 'Stale control', {}],
    ['application_version', nil, '1.0', {}],
    ['vendor_url', nil, 'https://legacy.example', {}],
    ['general_tags', nil, 'Microscopy', {}],
    ['operators', 'name', 'Alice', {}],
    ['setup_descriptions', 'vendor_device_name', 'Scope', { opt_type: 'setup' }],
    ['ontologies', 'label', 'Microscopy', {}],
    ['planned_maintenance', 'details', 'Calibrate', {}],
    ['unexpected_maintenance', 'details', 'Repair', {}],
  ].each do |column, key, value, options|
    it "preserves the existing #{column} filter" do
      expect(matching_ids(search_filter(column, value, opt: key, **options))).to eq([1])
    end
  end

  [
    ['created_by', nil, {}],
    ['name desc', nil, {}],
    ['software', 'comment', {}],
    ['software', "name') OR true --", {}],
    ['software', 'name', { opt_type: 'setup' }],
    ['data_storage_locations', 'valid_from', {}],
    ['data_formats', 'name', {}],
  ].each do |column, key, options|
    it "rejects unsupported #{column} #{key} filters without keeping a partial query" do
      valid = search_filter('name', 'Current device')
      invalid = search_filter(column, 'anything', opt: key, link: 'OR', **options)
      conditions = described_class.new(params: [valid, invalid, valid]).filter!

      expect(conditions[:query]).to eq('FALSE')
      expect(conditions[:error]).to include('is not allowed')
      expect(conditions[:joins]).to eq([])
    end
  end
end
