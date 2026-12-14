# frozen_string_literal: true

require 'simplecov'
require 'simplecov-lcov'
require 'simplecov-html'

SimpleCov::Formatter::LcovFormatter.config.report_with_single_file = true
SimpleCov.formatters = SimpleCov::Formatter::MultiFormatter.new([
                                                                  SimpleCov::Formatter::HTMLFormatter,
                                                                  SimpleCov::Formatter::LcovFormatter,
                                                                ])

SimpleCov.start 'rails' do
  add_group 'GraphQL', 'app/graphql'
  add_group 'REST API', 'app/api'
  add_filter 'app/graphql/chemotion_schema.rb'
  add_filter 'app/channels'
end

# This file is copied to spec/ when you run 'rails generate rspec:install'
ENV['RAILS_ENV'] ||= 'test'
require 'spec_helper'

# Test configuration as operator ENV, set before Rails boots. Plain `=`, not `

# watcher_sleep 0: the collector specs must not wait for files to age.
require 'tmpdir'
ENV['DATACOLLECTORS__SERVICES'] =
  '[{"name":"folderwatcherlocal","watcher_sleep":0},{"name":"filewatcherlocal","watcher_sleep":0},' \
  '{"name":"folderwatchersftp","watcher_sleep":0},{"name":"filewatchersftp","watcher_sleep":0}]'
ENV['DATACOLLECTORS__KEYDIR'] = "#{Dir.home}/.ssh/"
ENV['DATACOLLECTORS__LOCALCOLLECTORS'] = %([{"path":"#{Dir.mktmpdir(%w[chemotion_collector_test-])}"}])
ENV['DATACOLLECTORS__MAILCOLLECTOR__SERVER'] = 'imap.server.de'
ENV['DATACOLLECTORS__MAILCOLLECTOR__MAIL_ADDRESS'] = 'service@mail'
ENV['DATACOLLECTORS__MAILCOLLECTOR__PASSWORD'] = 'password'
ENV['DATACOLLECTORS__MAILCOLLECTOR__ALIASES'] = '["alias_one@kit.edu","alias_two@kit.edu"]'

ENV['SHRINE__CACHE'] = 'uploads/test/cache'
ENV['SHRINE__STORE'] = 'uploads/test'
ENV['STORAGE__STORES'] =
  '{"tmp":{"data_folder":"uploads/test/cache","thumbnail_folder":"uploads/test/cache"},' \
  '"local":{"data_folder":"uploads/test","thumbnail_folder":"uploads/test"}}'

ENV['RADAR__URL'] = 'https://radar.example.com'
ENV['RADAR__CLIENT_ID'] = 'test_id'
ENV['RADAR__CLIENT_SECRET'] = 'test_secret'
ENV['RADAR__REDIRECT_URI'] = 'https://redirect.example.com'

# .env.development switches the optional UI components on; specs that need one stub UiComponents.
ENV['UI_COMPONENTS__WEIGHING_TASKS'] = 'false'
ENV['UI_COMPONENTS__SAMPLE_EXPLORER'] = 'false'

require File.expand_path('../config/environment', __dir__)
require 'rspec/rails'
# require 'capybara/rails'
require 'database_cleaner'

require 'devise'
# Add additional requires below this line. Rails is not loaded until this point!

# Requires supporting ruby files with custom matchers and macros, etc, in
# spec/support/ and its subdirectories. Files matching `spec/**/*_spec.rb` are
# run as spec files by default. This means that files in spec/support that end
# in _spec.rb will both be required and run as specs, causing the specs to be
# run twice. It is recommended that you do not name files matching this glob to
# end with _spec.rb. You can configure this pattern with the --pattern
# option on the command line or in ~/.rspec, .rspec or `.rspec-local`.
#
# The following line is provided for convenience purposes. It has the downside
# of increasing the boot-up time by auto-requiring all files in the support
# directory. Alternatively, in the individual `*_spec.rb` files, manually
# require only the support files necessary.
#
Rails.root.glob('spec/support/**/*.rb').sort.each { |f| require f }

ActiveRecord::Migration.maintain_test_schema!

RSpec.configure do |config|
  config.include RSpec::Rails::RequestExampleGroup,
                 type: :request, file_path: %r{ spec/api }
  config.use_transactional_fixtures = false

  config.infer_spec_type_from_file_location!

  # config.include Devise::TestHelpers, type: :controller
  # config.extend ControllerMacros, type: :controller
  config.include ControllerHelpers, type: :controller
  config.include Devise::Test::ControllerHelpers, type: :controller
  config.include LoginMacros
  config.include CapybaraHelpers
  config.include ReportHelpers
  config.include PubchemHelpers
  config.include LogidzeHelpers
  config.include DelayedJobHelpers
  config.include ActiveSupport::Testing::TimeHelpers
  config.include SbmmSpecHelpers

  config.file_fixture_path = 'spec/fixtures'
end
