# frozen_string_literal: true

# Device Model Seeds
# will seed two devices with local-file and local-folder collectors respectively.
# Idempotent: will not create a device if it already exists.
# but will create collector folders for each device and touch files for each user.

# The collector root must lie in the operator allowlist datacollectors.localcollectors; unless ENV sets one, this
# process uses tmp/datacollector (absolute: the device validation compares absolute paths). Seeded devices cannot
# be updated later if the allowlist does not cover their directory.
ENV['DATACOLLECTORS__LOCALCOLLECTORS'] ||= [{ path: Rails.root.join('tmp/datacollector').to_s }].to_json

require 'factory_bot'
require 'faker'
require_relative '../../../spec/factories/devices.rb'
require_relative '../../../spec/factories/collector_datafiles.rb'

start_sequence =  ActiveRecord::Base.connection.execute("SELECT last_value FROM devices_id_seq;").first.fetch('last_value', nil)
[:file_local, :folder_local].each do |trait|
  FactoryBot.create(:device, trait, start_sequence: start_sequence)
rescue ActiveRecord::RecordInvalid => e
  puts "Device already exists: #{e.record.name}"
end

