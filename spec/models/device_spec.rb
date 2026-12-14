# frozen_string_literal: true

# == Schema Information
#
# Table name: devices
#
#  id                                :bigint           not null, primary key
#  account_active                    :boolean          default(FALSE)
#  datacollector_authentication      :string
#  datacollector_dir                 :string
#  datacollector_host                :string
#  datacollector_key_name            :string
#  datacollector_method              :string
#  datacollector_number_of_files     :string
#  datacollector_user                :string
#  datacollector_user_level_selected :boolean          default(FALSE)
#  deleted_at                        :datetime
#  email                             :string
#  first_name                        :string
#  last_name                         :string
#  name                              :string
#  name_abbreviation                 :string
#  novnc_password                    :string
#  novnc_target                      :string
#  novnc_token                       :string
#  serial_number                     :string
#  verification_status               :string           default("none")
#  visibility                        :boolean          default(FALSE)
#  created_at                        :datetime         not null
#  updated_at                        :datetime         not null
#
# Indexes
#
#  index_devices_on_deleted_at         (deleted_at)
#  index_devices_on_email              (email) UNIQUE
#  index_devices_on_name_abbreviation  (name_abbreviation) UNIQUE WHERE (name_abbreviation IS NOT NULL)
#
require 'rails_helper'

RSpec.describe Device do
  let(:user) { create(:person) }
  let(:device) { create(:device) }
  let(:device_with_novnc) { create(:device, :novnc_settings) }

  before do
    device.people << user
    device.save!
  end

  it 'handles user device relationship correctly' do
    expect(device.users).to eq Person.where id: user.id
  end

  describe '.encrypt_novnc_password' do
    before do
      device_with_novnc.update!({ novnc_password: 'testen' })
    end

    it 'returns an encryted novnc password' do
      expect(device_with_novnc.novnc_password).not_to eq('testen')
    end
  end

  describe '.decrypted_novnc_password' do
    before do
      device_with_novnc.update!({ novnc_password: 'testen' })
    end

    it 'returns a decrypted novnc password' do
      expect(device_with_novnc.decrypted_novnc_password).to eq('testen')
    end
  end

  describe '#destroy' do
    it 'keeps the soft-deleted record but releases its unique fields' do
      device.destroy
      deleted = described_class.only_deleted.find(device.id)

      expect(deleted.name_abbreviation).to be_nil
      expect(deleted.email).to be_nil
    end

    it 'frees the name abbreviation and email for a new device' do
      abbreviation = device.name_abbreviation
      email = device.email
      device.destroy

      new_device = build(:device, name_abbreviation: abbreviation, email: email)
      expect(new_device).to be_valid
      expect { new_device.save! }.not_to raise_error
    end
  end

  describe 'name abbreviation uniqueness' do
    it 'rejects an abbreviation that differs only in case' do
      taken = create(:device, name_abbreviation: 'Ab_c')

      duplicate = build(:device, name_abbreviation: taken.name_abbreviation.upcase)

      expect(duplicate).not_to be_valid
      expect(duplicate.errors.of_kind?(:name_abbreviation, :taken)).to be true
    end

    it 'lets a device change the case of its own abbreviation' do
      device.name_abbreviation = device.name_abbreviation.swapcase

      expect(device).to be_valid
    end

    it 'adds errors instead of raising when the abbreviation is missing' do
      new_device = described_class.new(name: 'x')

      expect(new_device).not_to be_valid
      expect(new_device.errors[:name_abbreviation]).to be_present
    end

    it 'still saves other changes to a device whose abbreviation is already duplicated' do
      create(:device, name_abbreviation: 'NMR_1')
      legacy = create(:device, name_abbreviation: 'Nmr_x')
      legacy.update_column(:name_abbreviation, 'nmr_1') # rubocop:disable Rails/SkipsModelValidations

      expect(legacy.reload.update(serial_number: '42')).to be true
    end

    it 'rejects clearing the abbreviation of an existing device' do
      [nil, ''].each do |blank|
        device.name_abbreviation = blank

        expect(device).not_to be_valid
        expect(device.errors.details[:name_abbreviation]).to eq [{ error: :blank }]
      end
    end

    it 'rejects an empty abbreviation that is already in use' do
      device.update_column(:name_abbreviation, '') # rubocop:disable Rails/SkipsModelValidations
      other = create(:device)
      other.name_abbreviation = ''

      expect(other).not_to be_valid
      expect(other.errors.of_kind?(:name_abbreviation, :taken)).to be true
      expect(other.errors.messages[:name_abbreviation]).to include 'Is already in use'
    end

    it 'can validate a soft-deleted device' do
      device.destroy

      expect { described_class.only_deleted.find(device.id).valid? }.not_to raise_error
    end
  end

  describe 'sftp keyfile validation' do
    let(:keydir) { Dir.mktmpdir }
    let(:sftp_device) do
      build(:device, datacollector_method: 'filewatchersftp', datacollector_dir: '/data',
                     datacollector_user: 'user', datacollector_host: 'host',
                     datacollector_authentication: 'keyfile', datacollector_key_name: 'id_test')
    end

    before do
      allow(AppConfig).to receive(:get).and_call_original
      allow(AppConfig).to receive(:get).with('datacollectors.keydir').and_return(keydir)
    end

    after { FileUtils.remove_entry(keydir) }

    it 'accepts an existing key file' do
      FileUtils.touch(File.join(keydir, 'id_test'))

      expect(sftp_device).to be_valid
    end

    it 'reports a key file that does not exist' do
      expect(sftp_device).not_to be_valid
      expect(sftp_device.errors.details[:datacollector_key_name]).to eq [{ error: :not_found }]
    end

    it 'reports a missing key name as blank' do
      sftp_device.datacollector_key_name = nil

      expect(sftp_device).not_to be_valid
      expect(sftp_device.errors.details[:datacollector_key_name]).to eq [{ error: :blank }]
    end

    it 'reports the key file as not found when no key directory is configured' do
      allow(AppConfig).to receive(:get).with('datacollectors.keydir').and_return(nil)

      expect(sftp_device).not_to be_valid
      expect(sftp_device.errors.details[:datacollector_key_name]).to eq [{ error: :not_found }]
    end
  end

  describe 'local datacollector allowlist' do
    let(:collector_root) { Dir.mktmpdir('collector-', Rails.root.join('tmp')) }
    let(:relative_root) { Pathname.new(collector_root).relative_path_from(Rails.root).to_s }
    let(:local_device) do
      build(:device, datacollector_method: 'filewatcherlocal', datacollector_dir: File.join(collector_root, 'dev'))
    end

    before do
      FileUtils.mkdir_p(File.join(collector_root, 'dev'))
      allow(AppConfig).to receive(:get).and_call_original
      allow(AppConfig).to receive(:get).with('datacollectors.localcollectors').and_return([{ path: relative_root }])
    end

    after { FileUtils.rm_rf(collector_root) }

    it 'accepts a directory below a relative allowlist entry' do
      local_device.valid?

      expect(local_device.errors[:datacollector_dir]).to be_empty
    end

    it 'resolves the path relative to the allowlist entry' do
      expect(local_device.send(:datacollector_localpath_config)).to eq('/dev')
    end

    it 'rejects a directory outside the allowlist' do
      outside = Dir.mktmpdir('outside-')
      local_device.datacollector_dir = outside
      local_device.valid?

      expect(local_device.errors.details[:datacollector_dir]).to include(error: :whitelist)
    ensure
      FileUtils.rm_rf(outside)
    end
  end
end
