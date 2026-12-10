# frozen_string_literal: true

class ChemSpectraConfig
  def initialize(app_config = nil)
    @app_config = app_config || AppConfig.new
  end

  def enabled?
    url.present?
  end

  def url
    @app_config.get_value('spectra.chemspectra.url').presence
  end
end
