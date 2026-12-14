# frozen_string_literal: true

module Ai
  module Inference
    NOT_CONFIGURED_BODY = { 'error' => 'Prediction service is not configured.' }.freeze

    def self.endpoint
      config = AppConfig.new
      [config.get_value('inference.url'), config.get_value('inference.port')]
    end

    def self.products(smis)
      url, port = endpoint
      return NOT_CONFIGURED_BODY if url.blank?

      body = { reactants: [smis.join('.')] }
      begin
        rsp = HTTParty.post(
          "http://#{url}:#{port}/forward",
          body: body.to_json,
          timeout: 30,
          headers: { 'Content-Type' => 'application/json' },
        )
        JSON.parse(rsp.body)[0]
      rescue StandardError
        { 'error' => 'Prediction Sever not found. Please try again later.' }
      end
    end

    def self.reactants(smis)
      url, port = endpoint
      return NOT_CONFIGURED_BODY if url.blank?

      body = { products: [smis.join('.')] }
      begin
        rsp = HTTParty.post(
          "http://#{url}:#{port}/retro",
          body: body.to_json,
          timeout: 30,
          headers: { 'Content-Type' => 'application/json' },
        )
        JSON.parse(rsp.body)[0]
      rescue StandardError
        { 'error' => 'Prediction Sever not found. Please try again later.' }
      end
    end
  end
end
