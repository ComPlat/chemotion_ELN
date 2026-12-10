# frozen_string_literal: true

class ConverterConfig
  def initialize(app_config = nil)
    @app_config = app_config || AppConfig.new
  end

  def enabled?
    url.present?
  end

  # nil when empty: labimotion only checks url for truthiness before sending an upload
  def url
    @app_config.get_value('converter.url').presence
  end

  def profile
    @app_config.get_value('converter.profile')
  end

  def secret_key
    @app_config.get_value('converter.secret_key')
  end

  def timeout
    @app_config.get_value('converter.timeout')
  end

  def ext
    @app_config.get_value('converter.ext')
  end
end
