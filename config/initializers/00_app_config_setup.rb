# frozen_string_literal: true

require_relative '../../app/services/app_config_checker'

# Runs first among the initializers (the name sorts first): later ones already read settings through AppConfig.
# The definitions cannot change at runtime, so they are loaded once and frozen; tenant values and ENV are still
# read on every call. A broken app_config.yml stops the boot here.
Rails.application.config.x.app_config_definitions =
  YAML.safe_load_file(Rails.root.join('config/app_config.yml'), permitted_classes: [Regexp]).freeze

begin
  AppConfigChecker.new.check!
rescue AppConfigChecker::AppConfigurationError => e
  puts e.message
  raise e
end
