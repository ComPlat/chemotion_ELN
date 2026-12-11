# frozen_string_literal: true

# to_prepare: ConverterConfig is autoloaded, and prepare runs before eager load, where labimotion first reads it.
Rails.application.config.to_prepare do
  Rails.application.config.converter = ConverterConfig.new
end
