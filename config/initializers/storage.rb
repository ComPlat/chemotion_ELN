# frozen_string_literal: true

# labimotion reads Rails.configuration.storage.primary_store at call time and knows nothing of AppConfig;
# this stand-in answers from AppConfig (storage.*) on every call.
storage_settings = Class.new do
  %w[stores primary_store secondary_store maximum_size].each do |name|
    define_method(name) { AppConfig.get("storage.#{name}") }
  end
end

Rails.application.configure do
  config.storage = storage_settings.new
end
