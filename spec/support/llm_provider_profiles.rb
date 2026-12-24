# frozen_string_literal: true

# The live presets file is per installation and not tracked, so specs read a fixture.
RSpec.configure do |config|
  config.before do
    stub_const('LlmProviderProfiles::CONFIG_PATH', Rails.root.join('spec/fixtures/llm_provider_profiles.yml'))
  end
end
