# frozen_string_literal: true

# @todo: DRY validation from AR Device model
module Datacollector
  # Dummy device for mail collector
  MailDevice = Struct.new(
    'MailDevice', :datacollector_method, :info,
    # unused attributes:
    :datacollector_dir, :datacollector_user_level_selected, :datacollector_number_of_files,
    :datacollector_host, :datacollector_user, :datacollector_authentication, :datacollector_key_name
  )

  # Configuration class for the Mailcollector
  # @note: This class is used to validate the configuration of the mailcollector
  class MailConfiguration < Datacollector::Configuration
    attr_reader :server, :mail_address, :password, :aliases, :port, :ssl

    # Get the email configuration
    #
    # @return [Hash] the email configuration
    # The datacollectors.mailcollector.* settings, read through AppConfig (port and ssl have their
    # defaults in app_config.yml). Without a server there is no mail collection to configure.
    def initialize(device = MailDevice.new('mailcollector', 'Mail Collector'))
      super

      @server = setting(:server)
      raise 'No mailcollector configuration!' if @server.blank?

      @mail_address = setting(:mail_address)
      @password = setting(:password)
      @aliases = setting(:aliases) || []
      @port = setting(:port)
      @ssl = setting(:ssl)
    end

    private

    def setting(name)
      AppConfig.get("datacollectors.mailcollector.#{name}")
    end
  end
end
