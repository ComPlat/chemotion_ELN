# frozen_string_literal: true

class Tenant
  def self.identifier
    new.identifier
  end

  def self.root_uri
    new.root_uri
  end

  def self.application_title
    new.application_title
  end

  attr_reader :application_title, :identifier, :root_uri

  def initialize
    app_config = AppConfig.new
    @identifier = app_config.get_value('tenant_identifier').freeze
    @root_uri = URI.parse(app_config.get_value('public_url')).freeze
    @application_title = app_config.get_value('application_title').freeze
  end
end
