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

# build dummy (empty) data files for a set of users and devices
#  the data can be collected by the datacollector and moved to the correponding
#  user's Inbox
name_abbrs = Person.limit(50).pluck(:name_abbreviation)
Device.where.not(datacollector_method: nil).limit(50).each do |device|
  FactoryBot.build(:data_for_collector, device: device, user_identifiers: name_abbrs)
end

