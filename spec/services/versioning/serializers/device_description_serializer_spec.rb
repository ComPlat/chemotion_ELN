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
end
