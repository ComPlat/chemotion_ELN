# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Versioning::Serializers::DeviceDescriptionSerializer do
  let(:user) { create(:person) }
  let(:device) { create(:device_description, creator: user, software: [{ 'name' => 'Control', 'version' => '1' }]) }

  it 'shows complete software rows and offers their stored values for reverting' do
    previous = device.software.deep_dup
    updated = [{ 'name' => 'Control', 'version' => '2' }, { 'name' => 'Analysis', 'role' => 'analysis' }]
    as_request { device.update!(software: updated) }
    history = described_class.call(DeviceDescription.with_log_data.find(device.id))
    change = history.filter_map { |entry| entry[:changes]['software'] }.last

    expect(change).to include(kind: :json, old_value: previous, new_value: updated,
                              revert: [:software], revertible_value: previous)

    Versioning::Reverters::DeviceDescriptionReverter.call(
      'db_id' => device.id, 'fields' => [{ 'name' => 'software', 'value' => change[:revertible_value] }],
    )
    expect(device.reload.software).to eq(previous)
  end

  it 'records and reverts a storage timestamp and format list' do
    device.update!(data_formats: ['TIFF (*.tif)'], data_storage_valid_from: Time.iso8601('2026-12-11T09:00:00Z'))
    as_request do
      device.update!(data_formats: ['HDF5 (*.hdf5, *.h5)'], data_storage_valid_from: nil,
                     remote_service_access: 'no', data_storage_location: '/data',
                     data_storage_comment: 'Local', instrument_web_page: 'https://instrument.example')
    end
    history = described_class.call(DeviceDescription.with_log_data.find(device.id))
    changes = history.last[:changes]

    expect(changes.keys).to include('data_formats', 'data_storage_valid_from', 'remote_service_access',
                                    'data_storage_location', 'data_storage_comment', 'instrument_web_page')
    Versioning::Reverters::DeviceDescriptionReverter.call(
      'db_id' => device.id,
      'fields' => %w[data_formats data_storage_valid_from].map do |field|
        { 'name' => field, 'value' => changes[field][:revertible_value] }
      end,
    )
    expect(device.reload.data_formats).to eq(['TIFF (*.tif)'])
    expect(device.data_storage_valid_from).to eq(Time.iso8601('2026-12-11T09:00:00Z'))
  end

  it 'records and reverts the custom format text independently of the selected formats' do
    device.update!(data_formats: ['*.txt', 'other'], data_formats_other: '*.custom')
    as_request { device.update!(data_formats_other: '*.updated') }
    history = described_class.call(DeviceDescription.with_log_data.find(device.id))
    change = history.last[:changes].fetch('data_formats_other')

    expect(change).to include(old_value: '*.custom', new_value: '*.updated', revertible_value: '*.custom')
    Versioning::Reverters::DeviceDescriptionReverter.call(
      'db_id' => device.id, 'fields' => [{ 'name' => 'data_formats_other', 'value' => change[:revertible_value] }],
    )

    expect(device.reload.data_formats_other).to eq('*.custom')
    expect(device.data_formats).to eq(['*.txt', 'other'])
  end

  it 'shows complete storage rows and reverts their locations, links and timestamps together' do
    previous = [{ 'location' => '/instrument', 'link' => 'https://archive.example',
                  'valid_from' => '2026-12-11T09:30:00.000Z' }]
    device.update!(data_storage_locations: previous)
    updated = [{ 'location' => '/backup', 'link' => '', 'valid_from' => nil }, *previous]
    as_request { device.update!(data_storage_locations: updated) }
    history = described_class.call(DeviceDescription.with_log_data.find(device.id))
    change = history.last[:changes].fetch('data_storage_locations')

    expect(change).to include(kind: :json, old_value: previous, new_value: updated,
                              revert: [:data_storage_locations], revertible_value: previous)
    Versioning::Reverters::DeviceDescriptionReverter.call(
      'db_id' => device.id, 'fields' => [{ 'name' => 'data_storage_locations', 'value' => change[:revertible_value] }],
    )
    expect(device.reload.data_storage_locations).to eq(previous)
  end

  it 'reverts the first table edit to its backfilled row when older history has no array' do
    timestamp = Time.iso8601('2026-12-11T09:30:00.123456Z')
    previous = [{ 'location' => '/instrument', 'link' => '', 'valid_from' => timestamp.iso8601(6) }]
    device.update!(data_storage_location: '/instrument', data_storage_valid_from: timestamp)
    old_history = DeviceDescription.with_log_data.find(device.id).log_data.data.deep_dup
    old_history['h'].each { |version| version['c'].delete('data_storage_locations') }
    DeviceDescription.without_logging do
      # Seed old history without callbacks or timestamp changes.
      device.update_columns(data_storage_locations: previous, log_data: Logidze::History.new(old_history)) # rubocop:disable Rails/SkipsModelValidations
    end
    as_request { device.update!(data_storage_locations: []) }
    history = described_class.call(DeviceDescription.with_log_data.find(device.id))
    change = history.last[:changes].fetch('data_storage_locations')

    expect(change).to include(old_value: previous, new_value: [], revertible_value: previous)
    Versioning::Reverters::DeviceDescriptionReverter.call(
      'db_id' => device.id, 'fields' => [{ 'name' => 'data_storage_locations', 'value' => change[:revertible_value] }],
    )
    expect(device.reload.data_storage_locations).to eq(previous)
  end

  [
    ['named software', ['Control', '1', 'https://vendor.example'], true],
    ['cleared software', ['Control', '1', 'https://vendor.example'], true, true],
    ['version-only software', [nil, '1', 'https://vendor.example'], true],
    ['no legacy software', [nil, nil, nil], false],
    ['empty legacy values', ['', '', ''], false],
    ['whitespace legacy values', [' ', '', ' '], true],
  ].each do |description, legacy_values, backfilled_software, clear_software|
    it "reverts the first software/data edit to the unlogged backfill with #{description}" do
      application_name, application_version, vendor_url = legacy_values
      device.update!(application_name: application_name, application_version: application_version,
                     vendor_url: vendor_url)
      software = if backfilled_software
                   [{ 'role' => '', 'name' => application_name || '', 'version' => application_version || '',
                      'installed' => nil, 'deactivated' => nil, 'comment' => '' }]
                 else
                   []
                 end
      previous = {
        'software' => software,
        'data_formats' => [],
        'instrument_web_page' => vendor_url == '' ? nil : vendor_url,
      }
      old_history = DeviceDescription.with_log_data.find(device.id).log_data.data.deep_dup
      old_history['h'].each { |version| previous.each_key { |key| version['c'].delete(key) } }
      DeviceDescription.without_logging do
        # Reproduce the migration's unlogged backfill.
        device.update_columns(previous.merge('log_data' => Logidze::History.new(old_history))) # rubocop:disable Rails/SkipsModelValidations
      end
      as_request do
        device.update!(software: clear_software ? [] : [{ 'name' => 'Analysis' }],
                       data_formats: ['TIFF (*.tif)'], instrument_web_page: 'https://instrument.example')
      end
      history = described_class.call(DeviceDescription.with_log_data.find(device.id))
      changes = history.last[:changes]

      previous.each do |field, value|
        expect(changes.fetch(field).slice(:old_value, :revertible_value)).to eq(
          { old_value: field == 'data_formats' ? '' : value, revertible_value: value }.compact,
        )
      end
      Versioning::Reverters::DeviceDescriptionReverter.call(
        'db_id' => device.id,
        'fields' => previous.keys.map { |field| { 'name' => field, 'value' => changes[field][:revertible_value] } },
      )
      expect(device.reload.attributes.slice(*previous.keys)).to eq(previous)
    end
  end

  it 'uses logged software, formats and URL values instead of the legacy backfill' do
    previous = {
      'software' => [{ 'name' => 'Analysis' }],
      'data_formats' => ['TIFF (*.tif)'],
      'instrument_web_page' => nil,
    }
    device.update!(previous.merge('application_name' => 'Control', 'application_version' => '1',
                                  'vendor_url' => 'https://vendor.example'))
    as_request do
      device.update!(software: [], data_formats: ['HDF5 (*.hdf5, *.h5)'],
                     instrument_web_page: 'https://instrument.example')
    end
    history = described_class.call(DeviceDescription.with_log_data.find(device.id))
    changes = history.last[:changes]

    previous.each do |field, value|
      expect(changes.fetch(field).slice(:old_value, :revertible_value)).to eq(
        { old_value: field == 'data_formats' ? value.join("\n") : value, revertible_value: value }.compact,
      )
    end
    Versioning::Reverters::DeviceDescriptionReverter.call(
      'db_id' => device.id,
      'fields' => previous.keys.map { |field| { 'name' => field, 'value' => changes[field][:revertible_value] } },
    )
    expect(device.reload.attributes.slice(*previous.keys)).to eq(previous)
  end

  it 'recomputes histories cached before software/data backfill values were included' do
    previous = device.software.deep_dup
    as_request { device.update!(software: []) }
    logged = DeviceDescription.with_log_data.find(device.id)
    cache = ActiveSupport::Cache::MemoryStore.new
    cache.write("versions/#{logged.cache_key}", [], version: "7-#{logged.cache_version}")
    allow(Rails).to receive(:cache).and_return(cache)

    history = described_class.call(logged)

    expect(history.last[:changes].fetch('software')).to include(revertible_value: previous)
  end
end
