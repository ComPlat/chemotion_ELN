# frozen_string_literal: true

Rails.application.configure do
  config.labimotion_ai = config_for(:labimotion_ai)
rescue StandardError => e
  Rails.logger.warn "Initializing labimotion_ai: configuration not loaded (#{e.message})"
  config.labimotion_ai = ActiveSupport::OrderedOptions.new
end
