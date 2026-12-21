# frozen_string_literal: true

# Chemotion module
module Chemotion
  # UiAPI class
  class UiAPI < Grape::API
    resource :ui do
      desc 'Initialize UI'
      get 'initialize' do
        app_config = AppConfig.new
        converter = ConverterConfig.new(app_config)
        has_nmrium_wrapper = app_config.get_value('spectra.nmriumwrapper.url').present?

        m_config = Rails.root.join('config/matrices.json')
        sfn_config = Chemotion::ScifinderNService.provider_config
        radar_config = app_config.get_value('radar.url')
        collector_address = Array(app_config.get_value('datacollectors.mailcollector.aliases')).last ||
                            app_config.get_value('datacollectors.mailcollector.mail_address')
        document_editor_config = DocumentEditorConfig.new

        {
          has_chem_spectra: ChemSpectraConfig.new(app_config).enabled?,
          has_nmrium_wrapper: has_nmrium_wrapper,
          matrices: File.exist?(m_config) ? JSON.parse(File.read(m_config)) : {},
          klasses: Labimotion::ElementKlass.where(is_active: true, is_generic: true)&.pluck(:name) || [],
          structure_editors: { editors: app_config.get_value('structure_editors.editors') },
          has_sfn: sfn_config.present? && current_user.matrix_check_by_name('scifinderN'),
          has_converter: converter.enabled?,
          converter: {
            converter_url: converter.url,
            converter_timeout: converter.timeout,
            converter_ext: converter.ext,
          },
          has_radar: radar_config.present?,
          molecule_viewer: Matrice.molecule_viewer,
          collector_address: collector_address.presence,
          third_party_apps: Entities::ThirdPartyAppEntity.represent(ThirdPartyApp.all),
          pg_cartridge: Chemotion::Application.config.pg_cartridge,
          version: Chemotion::Application.config.version,
          docserver: { available: document_editor_config.enabled?,
                       extensions: document_editor_config.available_file_extensions },
          ui_components: {
            weighing_tasks: app_config.get_value('ui_components.weighing_tasks'),
            sample_explorer: app_config.get_value('ui_components.sample_explorer'),
          },
        }
      end
    end
  end
end
