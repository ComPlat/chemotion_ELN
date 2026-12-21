# frozen_string_literal: true

module DataCite
  class Client
    include HTTParty
    format :json

    class NotFoundError < StandardError; end
    class UnprocessableEntity < StandardError; end

    # Read per client (i.e. per sync), not at class load, so tenant-set values apply without a restart.
    def initialize
      @base_uri = AppConfig.get('datacite.base_uri')
      @username = AppConfig.get('datacite.api_username')
      @password = AppConfig.get('datacite.api_password')
    end

    def get(doi)
      handle_response do
        self.class.get("/dois/#{doi}", options)
      end
    end

    def create(payload)
      handle_response do
        self.class.post('/dois/', options.merge(body: payload.to_json))
      end
    end

    def update(doi, payload)
      handle_response do
        self.class.put("/dois/#{doi}", options.merge(body: payload.to_json))
      end
    end

    private

    def handle_response
      response = yield

      Rails.logger.debug response.parsed_response if Rails.env.development?

      raise NotFoundError if response.code == 404
      raise UnprocessableEntity, prepare_error(response) if response.code == 422

      response.parsed_response
    end

    def prepare_error(response)
      response.parsed_response['errors'].map { |e| "#{e['source']} : #{e['title']}" }.join(', ')
    end

    def options
      {
        base_uri: @base_uri,
        basic_auth: {
          username: @username,
          password: @password,
        },
        headers: {
          'Content-Type': 'application/vnd.api+json',
        },
      }
    end
  end
end
