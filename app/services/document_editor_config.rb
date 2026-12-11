# frozen_string_literal: true

class DocumentEditorConfig
  attr_reader :app_config

  def initialize(app_config = AppConfig.new)
    @app_config = app_config
  end

  # Only an http(s) URL with a host is returned: the result goes into every page's script-src
  # (content_security_policy.rb).
  def docserver_script_url
    base_uri = app_config.get_value('editors.docserver.uri')
    api_path = app_config.get_value('editors.docserver.api')
    return unless base_uri.present? && api_path.present?

    uri = join_script_uri(base_uri, api_path)
    return uri.to_s if http_with_host?(uri)

    Rails.logger.warn("[DocumentEditorConfig] ignoring docserver URL: #{uri}")
    nil
  rescue URI::Error, ArgumentError => e
    Rails.logger.warn("[DocumentEditorConfig] invalid docserver URL: #{e.message}")
    nil
  end

  # The document server itself (the editor component loads its script from there), as a String, or nil.
  def docserver_url
    base_uri = app_config.get_value('editors.docserver.uri')
    return if base_uri.blank?

    uri = URI.parse(base_uri)
    uri.to_s if http_with_host?(uri)
  rescue URI::Error
    nil
  end

  def enabled?
    editor_enabled = app_config.get_value('editors.docserver.enable')
    editor_configured = docserver_script_url.present?

    editor_enabled && editor_configured
  end

  def info_address
    app_config.get_value('editors.info.address')
  end

  def info_title
    app_config.get_value('editors.info.title')
  end

  def info_name
    app_config.get_value('editors.info.name')
  end

  def info_logo
    app_config.get_value('editors.info.logo')
  end

  def info_mail
    app_config.get_value('editors.info.mail')
  end

  def info_website
    app_config.get_value('editors.info.website')
  end

  def info_feedback_url
    app_config.get_value('editors.info.feedbackurl')
  end

  def callbackserver_url
    app_config.get_value('editors.docserver.callback_server')
  end

  def available_file_extensions
    app_config.get_value('editors.docserver.ext')
  end

  private

  # the base with a trailing slash, merged with the api path; the base alone when it is no http(s) URL
  def join_script_uri(base_uri, api_path)
    base = URI.parse(base_uri.end_with?('/') ? base_uri : "#{base_uri}/")
    # checked before the merge: URI::FTP#merge raises NoMethodError (Ruby 3.2), not URI::Error
    http_with_host?(base) ? base.merge(api_path) : base
  end

  def http_with_host?(uri)
    uri.is_a?(URI::HTTP) && uri.host.present? # URI::HTTPS is a subclass
  end
end
