# frozen_string_literal: true

module Ai
  # HTTP transport to the prediction service configured in
  # +Rails.configuration.inference+ (+url+, +port+, +scheme+, +verify_ssl+).
  module InferenceClient
    DEFAULT_TIMEOUT = 60

    module_function

    # @return [Hash, Array] parsed JSON body
    # @raise [StandardError] on transport or parse failure
    def get_json(path, query: nil, timeout: DEFAULT_TIMEOUT)
      JSON.parse(request(:get, path, query: query, timeout: timeout).body)
    end

    # @param verb [Symbol] +:get+ or +:post+
    # @return [HTTParty::Response]
    # @raise [RuntimeError] when no service url is configured
    def request(verb, path, query: nil, body: nil, timeout: DEFAULT_TIMEOUT)
      options = { timeout: timeout, verify: verify_ssl? }
      options[:query] = query if query
      options[:body] = body if body
      HTTParty.public_send(verb, "#{base_url}#{path}", options)
    end

    def base_url
      config = Rails.configuration.inference
      raise 'inference url is not configured' if config.url.blank?

      scheme = config.scheme.presence || 'https'
      port = config.port.present? ? ":#{config.port}" : ''
      "#{scheme}://#{config.url}#{port}"
    end

    def verify_ssl?
      Rails.configuration.inference.verify_ssl.to_s != 'false'
    end
  end
end
