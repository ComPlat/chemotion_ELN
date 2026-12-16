# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Import::ImportCollections do
  let(:user) { create(:person) }
  let(:device) { create(:device_description, creator: user) }
  let(:importer) { described_class.new(nil, user.id) }
  let(:photo_identifier) { '00000000-0000-4000-8000-000000000001' }
  let(:screenshot_identifier) { '00000000-0000-4000-8000-000000000002' }
  let(:photo) do
    create(:attachment, :with_image, filename: "#{photo_identifier}.jpg", created_by: user.id, attachable: nil)
  end
  let(:screenshot) do
    create(:attachment, :with_image, filename: "#{screenshot_identifier}.jpg", created_by: user.id, attachable: nil)
  end

  after { FileUtils.remove_entry(importer.instance_variable_get(:@tmp_dir)) }

  def import_images(source_device)
    data = {
      'DeviceDescription' => { 'device' => source_device },
      'Attachment' => {
        'screenshot' => { 'attachable_type' => 'DeviceDescription', 'attachable_id' => 'device',
                          'identifier' => screenshot_identifier, 'filename' => 'screenshot.jpg',
                          'aasm_state' => 'idle' },
        'photo' => { 'attachable_type' => 'DeviceDescription', 'attachable_id' => 'device',
                     'identifier' => photo_identifier, 'filename' => 'device.jpg', 'aasm_state' => 'idle' },
      },
    }
    importer.instance_variable_set(:@data, data)
    importer.instance_variable_set(:@instances, { 'DeviceDescription' => { 'device' => device } })
    importer.instance_variable_set(:@attachments, [screenshot.id, photo.id])
    importer.send(:import_attachments)
    data
  end

  it 'remaps the selected device image to its imported UUID rather than selecting the earlier screenshot' do
    device.update!(device_image_identifier: photo_identifier)

    data = import_images('device_image_identifier' => photo_identifier)

    expect(device.reload.device_image_identifier).to eq(photo.identifier)
    expect(device.attachments.pluck(:id)).to contain_exactly(screenshot.id, photo.id)
    expect(data.dig('Attachment', 'photo', 'identifier')).to eq(photo_identifier)
  end

  it 'keeps an explicit empty selection even when the archive contains images' do
    import_images('device_image_identifier' => nil)

    expect(device.reload.device_image_identifier).to be_nil
    expect(device.attachments.count).to eq(2)
  end

  it 'preserves the first-image behavior for archives created before explicit selection existed' do
    import_images({})

    expect(device.reload.device_image_identifier).to eq(screenshot.identifier)
    expect(device.attachments.count).to eq(2)
  end
end
